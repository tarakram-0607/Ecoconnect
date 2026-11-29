// Admin specific logic

function checkAdminAuth() {
    const isAdmin = localStorage.getItem('ecoAdmin');
    const token = localStorage.getItem('ecoAdminToken');
    if (isAdmin !== 'true' || !token) {
        localStorage.removeItem('ecoAdmin');
        localStorage.removeItem('ecoAdminToken');
        window.location.href = 'admin-login.html';
    }
}

const adminSidebarHTML = `
    <div class="sidebar-header" style="border-bottom: 1px solid rgba(255,255,255,0.1); background: #1A202C;">
        <i class="fa-solid fa-shield-halved logo-icon" style="color: white;"></i>
        <h2 style="color: white;">Admin Portal</h2>
    </div>
    <ul class="sidebar-nav">
        <li class="nav-item admin-nav" data-page="admin-dashboard.html" onclick="location.href='admin-dashboard.html'"><i class="fa-solid fa-chart-line"></i> Overview</li>
        <li class="nav-item admin-nav" data-page="admin-reports.html" onclick="location.href='admin-reports.html'"><i class="fa-solid fa-triangle-exclamation"></i> Manage Reports</li>
        <li class="nav-item admin-nav" data-page="admin-dustbins.html" onclick="location.href='admin-dustbins.html'"><i class="fa-solid fa-trash-can"></i> Manage Dustbins</li>
        <li class="nav-item admin-nav" onclick="adminLogout()" style="margin-top: 50px; color: #E53E3E;"><i class="fa-solid fa-right-from-bracket"></i> Logout</li>
    </ul>
`;

const adminTopbarHTML = `
    <i class="fa-solid fa-bars menu-toggle" id="menuToggle"></i>
    <div class="topbar-right" style="margin-left: auto;">
        <div class="user-profile-sm">
            <img src="https://ui-avatars.com/api/?name=Admin&background=1A202C&color=fff" alt="Admin">
            <span class="d-none-sm">Administrator</span>
        </div>
    </div>
`;

function initAdminLayout() {
    const sidebar = document.getElementById('sidebar');
    const topbar = document.getElementById('topbar');
    
    if (sidebar) {
        sidebar.innerHTML = adminSidebarHTML;
        // Make admin sidebar dark for distinction
        sidebar.style.backgroundColor = '#2D3748';
        sidebar.style.color = 'white';
    }
    if (topbar) topbar.innerHTML = adminTopbarHTML;
    
    // Set Active Nav Item
    const currentPath = window.location.pathname.split('/').pop();
    document.querySelectorAll('.admin-nav').forEach(item => {
        if (item.getAttribute('data-page') === currentPath) {
            item.style.backgroundColor = 'var(--primary-color)';
            item.style.color = 'white';
        } else if (item.getAttribute('data-page')) {
            item.style.color = '#CBD5E0'; // lighter grey for dark sidebar
        }
    });

    // Sidebar Toggle Logic
    const menuToggle = document.getElementById('menuToggle');
    if (menuToggle && sidebar) {
        const overlay = document.createElement('div');
        overlay.className = 'sidebar-overlay';
        document.body.appendChild(overlay);

        menuToggle.addEventListener('click', () => {
            sidebar.classList.add('open');
            overlay.classList.add('show');
        });

        overlay.addEventListener('click', () => {
            sidebar.classList.remove('open');
            overlay.classList.remove('show');
        });
    }
}

function adminLogout() {
    localStorage.removeItem('ecoAdmin');
    localStorage.removeItem('ecoAdminToken');
    window.location.href = 'admin-login.html';
}

document.addEventListener('DOMContentLoaded', () => {
    // Only check auth if we are on an admin page that is not login
    if(window.location.pathname.includes('admin-') && !window.location.pathname.includes('admin-login')) {
        checkAdminAuth();
        initAdminLayout();
    }
});
