// ============================================
// TRILLA TECH — Admin Panel
// Only the repo owner can post projects.
// Uses a GitHub Fine-Grained Token stored in localStorage.
// ============================================

const GH_OWNER = 'YOUR_GITHUB_USERNAME';   // <-- change this
const GH_REPO  = 'trillatech';             // <-- change if your repo has another name
const GH_BRANCH = 'main';
const PROJECTS_PATH = 'projects.js';
const ASSETS_DIR = 'assets/projects';

// ---------- Auth helpers ----------
function getToken() {
  return localStorage.getItem('tt_gh_token') || '';
}
function setToken(t) {
  localStorage.setItem('tt_gh_token', t);
}
function clearToken() {
  localStorage.removeItem('tt_gh_token');
}
function isLoggedIn() {
  return !!getToken();
}

// ---------- Verify token & owner ----------
async function verifyAdmin() {
  const token = getToken();
  if (!token) return false;
  try {
    const res = await fetch('https://api.github.com/user', {
      headers: { Authorization: `Bearer ${token}` }
    });
    if (!res.ok) return false;
    const user = await res.json();
    return user.login.toLowerCase() === GH_OWNER.toLowerCase();
  } catch {
    return false;
  }
}

// ---------- Show/hide admin UI ----------
async function initAdminUI() {
  const postBtn = document.getElementById('postProjectBtn');
  if (!postBtn) return;

  if (await verifyAdmin()) {
    postBtn.style.display = 'inline-flex';
  } else {
    postBtn.style.display = 'none';
  }
}

// ---------- Login prompt ----------
function promptLogin() {
  const token = prompt(
    'Paste your GitHub Fine-Grained Token (starts with github_pat_...):\n\n' +
    'It will be stored only in this browser.'
  );
  if (token && token.trim()) {
    setToken(token.trim());
    location.reload();
  }
}

// ---------- Logout ----------
function logoutAdmin() {
  if (confirm('Log out of admin mode?')) {
    clearToken();
    location.reload();
  }
}

// ---------- Get current projects.js + sha ----------
async function getProjectsFile() {
  const res = await fetch(
    `https://api.github.com/repos/${GH_OWNER}/${GH_REPO}/contents/${PROJECTS_PATH}?ref=${GH_BRANCH}`,
    { headers: { Authorization: `Bearer ${getToken()}` } }
  );
  if (!res.ok) throw new Error('Could not fetch projects.js');
  const data = await res.json();
  // atob is base64 decode; handle unicode safely
  const content = decodeURIComponent(escape(atob(data.content)));
  return { content, sha: data.sha };
}

// ---------- Upload image to /assets/projects/ ----------
async function uploadImage(file) {
  const token = getToken();
  const filename = `${Date.now()}-${file.name.replace(/\s+/g, '-')}`;
  const path = `${ASSETS_DIR}/${filename}`;

  // Read file as base64
  const base64 = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = reader.result;
      resolve(result.split(',')[1]); // strip data:image/...;base64,
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });

  const res = await fetch(
    `https://api.github.com/repos/${GH_OWNER}/${GH_REPO}/contents/${path}`,
    {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        message: `Upload ${filename}`,
        content: base64,
        branch: GH_BRANCH
      })
    }
  );

  if (!res.ok) {
    const err = await res.json();
    throw new Error(err.message || 'Image upload failed');
  }

  // Return the public raw URL
  return `https://raw.githubusercontent.com/${GH_OWNER}/${GH_REPO}/${GH_BRANCH}/${path}`;
}

// ---------- Append a project to projects.js ----------
async function addProjectToRepo(project) {
  const { content, sha } = await getProjectsFile();

  // Parse existing array, append, and re-serialize
  const fn = new Function(`${content}; return projects;`);
  const existing = fn();
  existing.unshift(project); // newest first

  const newContent =
    `// ============================================\n` +
    `// TRILLA TECH — Projects Data (auto-updated)\n` +
    `// ============================================\n\n` +
    `const projects = ${JSON.stringify(existing, null, 2)};\n`;

  // Encode unicode to base64
  const b64 = btoa(unescape(encodeURIComponent(newContent)));

  const res = await fetch(
    `https://api.github.com/repos/${GH_OWNER}/${GH_REPO}/contents/${PROJECTS_PATH}`,
    {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${getToken()}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        message: `Add project: ${project.title}`,
        content: b64,
        sha,
        branch: GH_BRANCH
      })
    }
  );

  if (!res.ok) {
    const err = await res.json();
    throw new Error(err.message || 'Could not update projects.js');
  }
}

// ---------- Open / close post modal ----------
function openPostModal() {
  document.getElementById('postModal').classList.add('active');
  document.body.style.overflow = 'hidden';
}
function closePostModal() {
  document.getElementById('postModal').classList.remove('active');
  document.body.style.overflow = '';
}

// ---------- Handle form submit ----------
async function handlePostSubmit(e) {
  e.preventDefault();
  const status = document.getElementById('postStatus');
  const submitBtn = document.getElementById('postSubmitBtn');

  const title = document.getElementById('postTitle').value.trim();
  const description = document.getElementById('postDescription').value.trim();
  const tagsRaw = document.getElementById('postTags').value.trim();
  const video = document.getElementById('postVideo').value.trim();
  const imageFile = document.getElementById('postImage').files[0];

  if (!title || !description) {
    status.textContent = 'Title and description are required.';
    status.className = 'form-status error';
    return;
  }

  submitBtn.disabled = true;
  submitBtn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Publishing...';
  status.textContent = '';
  status.className = 'form-status';

  try {
    let imageUrl = '';
    if (imageFile) {
      status.textContent = 'Uploading image...';
      imageUrl = await uploadImage(imageFile);
    }

    const tags = tagsRaw
      ? tagsRaw.split(',').map(t => t.trim()).filter(Boolean)
      : [];

    const project = {
      title,
      description,
      image: imageUrl,
      video: video || '',
      tags,
      link: ''
    };

    status.textContent = 'Saving project...';
    await addProjectToRepo(project);

    status.textContent = '✓ Published! Render will redeploy in a few seconds.';
    status.className = 'form-status success';

    setTimeout(() => {
      closePostModal();
      location.reload();
    }, 2500);
  } catch (err) {
    status.textContent = `Error: ${err.message}`;
    status.className = 'form-status error';
    submitBtn.disabled = false;
    submitBtn.innerHTML = '<i class="fas fa-cloud-upload-alt"></i> Publish project';
  }
}

// ---------- Init ----------
window.addEventListener('DOMContentLoaded', () => {
  initAdminUI();

  // Show a small "Sign in" link only if the URL has ?admin=1
  if (new URLSearchParams(location.search).get('admin') === '1' && !isLoggedIn()) {
    const nav = document.querySelector('.nav-links');
    if (nav) {
      const a = document.createElement('a');
      a.href = 'javascript:void(0)';
      a.textContent = 'Sign in (admin)';
      a.style.color = '#7B5CFF';
      a.onclick = promptLogin;
      nav.appendChild(a);
    }
  }
});
