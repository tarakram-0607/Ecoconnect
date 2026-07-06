// Leaflet map initialization
document.addEventListener('DOMContentLoaded', () => {
    const mapEl = document.getElementById('map');
    if(mapEl) {
        // Initialize map centered at Delhi (default)
        const map = L.map('map').setView([28.6139, 77.2090], 13);

        L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
            maxZoom: 19,
            attribution: '© OpenStreetMap'
        }).addTo(map);

        // Custom icons
        const createIcon = (color) => {
            return L.divIcon({
                className: 'custom-div-icon',
                html: `<div style="background-color:${color}; width:20px; height:20px; border-radius:50%; border:2px solid white; box-shadow:0 2px 5px rgba(0,0,0,0.3);"></div>`,
                iconSize: [20, 20],
                iconAnchor: [10, 10]
            });
        };
        
        const centerIcon = L.divIcon({
            className: 'custom-div-icon',
            html: `<div style="background-color:blue; width:20px; height:20px; border:2px solid white; box-shadow:0 2px 5px rgba(0,0,0,0.3); display:flex; align-items:center; justify-content:center; color:white; font-size:10px;"><i class="fa-solid fa-recycle"></i></div>`,
            iconSize: [20, 20],
            iconAnchor: [10, 10]
        });

        const iconGreen = createIcon('green');
        const iconOrange = createIcon('orange');
        const iconRed = createIcon('red');

        // Load dustbins
        const dustbinsStr = localStorage.getItem('ecoDustbins');
        if(dustbinsStr) {
            const dustbins = JSON.parse(dustbinsStr);
            dustbins.forEach(bin => {
                let icon = iconGreen;
                if(bin.fillLevel >= 80 && bin.fillLevel < 95) icon = iconOrange;
                else if(bin.fillLevel >= 95) icon = iconRed;

                L.marker([bin.lat, bin.lng], {icon: icon})
                 .addTo(map)
                 .bindPopup(`<b>${bin.type} Bin</b><br>Status: ${bin.status}<br>Fill Level: ${bin.fillLevel}%<br><br><button class="btn btn-outline" style="padding: 5px 10px; font-size: 0.8rem;" onclick="location.href='report.html?id=${bin.id}'">Report Issue</button>`);
            });
        }
        
        // Mock Recycling centers around the same area
        L.marker([28.6250, 77.2150], {icon: centerIcon}).addTo(map).bindPopup("<b>GreenRecycle Hub</b><br>Sector 14");
        L.marker([28.6000, 77.2000], {icon: centerIcon}).addTo(map).bindPopup("<b>EcoDispose Tech</b><br>Industrial Area");
    }
});
