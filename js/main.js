// Global application logic

// Check auth status
function checkAuth() {
    const user = localStorage.getItem('ecoUser');
    const path = window.location.pathname;
    
    // If not logged in and not on index page, redirect to login
    if (!user && !path.endsWith('index.html') && path !== '/' && !path.endsWith('csp/')) {
        window.location.href = 'index.html';
    }
    
    // If logged in and on index page, redirect to dashboard
    if (user && (path.endsWith('index.html') || path === '/' || path.endsWith('csp/'))) {
        window.location.href = 'dashboard.html';
    }
}

// Layout HTML injection for reusability
const sidebarHTML = `
    <div class="sidebar-header">
        <i class="fa-solid fa-leaf logo-icon"></i>
        <h2>EcoConnect</h2>
    </div>
    <ul class="sidebar-nav">
        <li class="nav-item" data-page="dashboard.html" onclick="location.href='dashboard.html'"><i class="fa-solid fa-house"></i> Dashboard</li>
        <li class="nav-item" data-page="map.html" onclick="location.href='map.html'"><i class="fa-solid fa-map-location-dot"></i> Nearby Dustbins</li>
        <li class="nav-item" data-page="companies.html" onclick="location.href='companies.html'"><i class="fa-solid fa-building-user"></i> Recycling Centers</li>
        <li class="nav-item" data-page="learn.html" onclick="location.href='learn.html'"><i class="fa-solid fa-book-open"></i> Learn & Guide</li>
        <li class="nav-item" data-page="report.html" onclick="location.href='report.html'"><i class="fa-solid fa-camera"></i> Report Issue</li>
        <li class="nav-item" data-page="community.html" onclick="location.href='community.html'"><i class="fa-solid fa-users"></i> Community</li>
        <li class="nav-item" data-page="rewards.html" onclick="location.href='rewards.html'"><i class="fa-solid fa-award"></i> Rewards</li>
        <li class="nav-item" data-page="calculators.html" onclick="location.href='calculators.html'"><i class="fa-solid fa-calculator"></i> Calculators</li>
        <li class="nav-item" data-page="scanner.html" onclick="location.href='scanner.html'"><i class="fa-solid fa-qrcode"></i> QR Scanner</li>
        <li class="nav-item" data-page="products.html" onclick="location.href='products.html'"><i class="fa-solid fa-bag-shopping"></i> Eco Products</li>
        <li class="nav-item" data-page="chatbot.html" onclick="location.href='chatbot.html'"><i class="fa-solid fa-robot"></i> AI Chatbot</li>
        <li class="nav-item" data-page="profile.html" onclick="location.href='profile.html'"><i class="fa-solid fa-user"></i> Profile</li>
        <li class="nav-item" data-page="info.html" onclick="location.href='info.html'"><i class="fa-solid fa-circle-info"></i> About/Contact</li>
    </ul>
`;

const topbarHTML = `
    <i class="fa-solid fa-bars menu-toggle" id="menuToggle"></i>
    <div class="search-bar" style="display: none;"> <!-- Hidden on mobile by default -->
        <i class="fa-solid fa-magnifying-glass"></i>
        <input type="text" placeholder="Search eco tips...">
    </div>
    <div class="topbar-right">
        <button class="icon-btn" id="themeToggle"><i class="fa-regular fa-moon"></i></button>
        <button class="icon-btn" onclick="location.href='chatbot.html'"><i class="fa-regular fa-message"></i></button>
        <button class="icon-btn"><i class="fa-regular fa-bell"></i></button>
        <div class="user-profile-sm" style="cursor:pointer;" onclick="location.href='profile.html'">
            <img src="https://ui-avatars.com/api/?name=User&background=2F855A&color=fff" alt="User" id="topbarAvatar">
            <span id="topbarName" class="d-none-sm">User</span>
        </div>
    </div>
`;

function initLayout() {
    const sidebar = document.getElementById('sidebar');
    const topbar = document.getElementById('topbar');
    
    if (sidebar) sidebar.innerHTML = sidebarHTML;
    if (topbar) topbar.innerHTML = topbarHTML;
    
    // Set Active Nav Item
    const currentPath = window.location.pathname.split('/').pop() || 'index.html';
    document.querySelectorAll('.nav-item').forEach(item => {
        if (item.getAttribute('data-page') === currentPath) {
            item.classList.add('active');
        }
    });

    // Populate user info
    const userStr = localStorage.getItem('ecoUser');
    if (userStr && document.getElementById('topbarName')) {
        const user = JSON.parse(userStr);
        document.getElementById('topbarName').textContent = user.name || 'User';
        document.getElementById('topbarAvatar').src = `https://ui-avatars.com/api/?name=${encodeURIComponent(user.name || 'U')}&background=2F855A&color=fff`;
    }
    
    // Sidebar Toggle Logic
    const menuToggle = document.getElementById('menuToggle');
    if (menuToggle && sidebar) {
        // Create overlay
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

    // Theme Toggle Logic
    const themeToggle = document.getElementById('themeToggle');
    if (themeToggle) {
        const currentTheme = localStorage.getItem('ecoTheme') || 'light';
        document.documentElement.setAttribute('data-theme', currentTheme);
        updateThemeIcon(currentTheme);

        themeToggle.addEventListener('click', () => {
            let theme = document.documentElement.getAttribute('data-theme');
            let newTheme = theme === 'dark' ? 'light' : 'dark';
            document.documentElement.setAttribute('data-theme', newTheme);
            localStorage.setItem('ecoTheme', newTheme);
            updateThemeIcon(newTheme);
        });
    }
}

function updateThemeIcon(theme) {
    const icon = document.querySelector('#themeToggle i');
    if(icon) {
        if(theme === 'dark') {
            icon.className = 'fa-solid fa-sun';
        } else {
            icon.className = 'fa-regular fa-moon';
        }
    }
}

function logout() {
    localStorage.removeItem('ecoUser');
    localStorage.removeItem('ecoToken');
    window.location.href = 'index.html';
}

// Initialize on load
document.addEventListener('DOMContentLoaded', () => {
    checkAuth();
    initLayout();
    if (window.EcoAPI && localStorage.getItem('ecoUser')) {
        window.EcoAPI.ensureCitizenSession();
    }
});
