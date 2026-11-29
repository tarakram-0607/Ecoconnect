// Leaflet Community Cleanliness & Nearby Dustbins Map
document.addEventListener('DOMContentLoaded', () => {
    const mapEl = document.getElementById('map');
    if (!mapEl) return;

    // Initialize map centered at Delhi (default)
    const map = L.map('map').setView([28.6139, 77.2090], 12);

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 19,
        attribution: '© OpenStreetMap'
    }).addTo(map);

    const complaintLayer = L.layerGroup().addTo(map);
    const dustbinLayer = L.layerGroup().addTo(map);
    const markerIndex = new Map();

    // Existing dustbin & recycling center icons
    const createCircleIcon = (color) => L.divIcon({
        className: 'custom-div-icon',
        html: `<div style="background-color:${color}; width:16px; height:16px; border-radius:50%; border:2px solid white; box-shadow:0 2px 5px rgba(0,0,0,0.3);"></div>`,
        iconSize: [16, 16],
        iconAnchor: [8, 8]
    });

    const centerIcon = L.divIcon({
        className: 'custom-div-icon',
        html: `<div style="background-color:blue; width:20px; height:20px; border-radius:4px; border:2px solid white; box-shadow:0 2px 5px rgba(0,0,0,0.3); display:flex; align-items:center; justify-content:center; color:white; font-size:10px;"><i class="fa-solid fa-recycle"></i></div>`,
        iconSize: [20, 20],
        iconAnchor: [10, 10]
    });

    const createComplaintIcon = (status) => {
        const meta = EcoAPI.getStatusMeta(status);
        return L.divIcon({
            className: 'complaint-pin-wrapper',
            html: `<div class="complaint-pin" style="background-color:${meta.hexColor};"><i class="fa-solid ${meta.icon}"></i></div>`,
            iconSize: [28, 28],
            iconAnchor: [14, 28],
            popupAnchor: [0, -24]
        });
    };

    function renderStaticDustbinsAndCenters() {
        dustbinLayer.clearLayers();
        const iconGreen = createCircleIcon('green');
        const iconOrange = createCircleIcon('orange');
        const iconRed = createCircleIcon('red');

        const dustbinsStr = localStorage.getItem('ecoDustbins');
        if (dustbinsStr) {
            const dustbins = JSON.parse(dustbinsStr);
            dustbins.forEach((bin) => {
                let icon = iconGreen;
                if (bin.fillLevel >= 80 && bin.fillLevel < 95) icon = iconOrange;
                else if (bin.fillLevel >= 95) icon = iconRed;

                L.marker([bin.lat, bin.lng], { icon })
                    .addTo(dustbinLayer)
                    .bindPopup(
                        `<b>${EcoAPI.escapeHtml(bin.type)} Bin</b><br>Status: ${EcoAPI.escapeHtml(bin.status)}<br>Fill Level: ${bin.fillLevel}%<br><br><button class="btn btn-outline" style="padding: 5px 10px; font-size: 0.8rem;" onclick="location.href='report.html?id=${bin.id}'">Report Issue</button>`
                    );
            });
        }

        L.marker([28.6250, 77.2150], { icon: centerIcon })
            .addTo(dustbinLayer)
            .bindPopup('<b>GreenRecycle Hub</b><br>Sector 14');
        L.marker([28.6000, 77.2000], { icon: centerIcon })
            .addTo(dustbinLayer)
            .bindPopup('<b>EcoDispose Tech</b><br>Industrial Area');
    }

    function buildPopupHtml(complaint) {
        const meta = EcoAPI.getStatusMeta(complaint.status);
        const currentUser = EcoAPI.getCitizenUser();
        const isOwner = currentUser && currentUser.phone && currentUser.phone === complaint.citizenPhone;
        const canVerify = isOwner && (complaint.status === 'In Progress' || complaint.status === 'Awaiting Verification');
        const reportedAt = new Date(complaint.createdAt).toLocaleString();

        const verifyButtonHtml = canVerify
            ? `<button type="button" class="btn btn-primary btn-block" style="padding:6px 10px; font-size:0.8rem; margin-top:8px;" onclick="window.verifyMapComplaint('${complaint.id}')">
                   <i class="fa-solid fa-check-double"></i> Verify Cleaning Completed
               </button>`
            : '';

        const descHtml = complaint.description
            ? `<div style="font-size:0.8rem; color:#4A5568; margin-top:4px;">${EcoAPI.escapeHtml(complaint.description)}</div>`
            : '';

        return `
            <div class="complaint-popup">
                <div style="display:flex; justify-content:space-between; align-items:center; gap:6px; margin-bottom:4px;">
                    <strong style="font-size:0.95rem;">${EcoAPI.escapeHtml(complaint.complaintCode)}</strong>
                    <span class="badge ${meta.badgeClass}" style="font-size:0.72rem;">${EcoAPI.escapeHtml(meta.label)}</span>
                </div>
                <img src="${EcoAPI.escapeHtml(complaint.photoUrl)}" alt="Complaint ${EcoAPI.escapeHtml(complaint.complaintCode)}">
                <div style="font-size:0.84rem; line-height:1.45;">
                    <div><strong>PIN Code:</strong> ${EcoAPI.escapeHtml(complaint.pinCode)}</div>
                    <div><strong>Category:</strong> ${EcoAPI.escapeHtml(complaint.category)}</div>
                    <div><strong>Location:</strong> ${EcoAPI.escapeHtml(complaint.locationName)}</div>
                    <div><strong>Reported:</strong> ${EcoAPI.escapeHtml(reportedAt)}</div>
                </div>
                ${descHtml}
                ${verifyButtonHtml}
            </div>
        `;
    }

    // Spread markers slightly only when multiple complaints share exact coordinates
    function getAdjustedCoordinates(complaints) {
        const coordBuckets = new Map();
        return complaints.map((c) => {
            const key = `${c.coordinates.lat.toFixed(5)},${c.coordinates.lng.toFixed(5)}`;
            const idx = coordBuckets.get(key) || 0;
            coordBuckets.set(key, idx + 1);
            if (idx === 0) {
                return [c.coordinates.lat, c.coordinates.lng];
            }
            const angle = idx * 2.39996; // golden angle
            const radius = 0.00018 * Math.sqrt(idx);
            return [
                c.coordinates.lat + radius * Math.cos(angle),
                c.coordinates.lng + radius * Math.sin(angle)
            ];
        });
    }

    async function refreshPinSuggestions() {
        try {
            const { pinCodes } = await EcoAPI.fetchPinCodes();
            const datalist = document.getElementById('pinCodeSuggestions');
            if (datalist && Array.isArray(pinCodes)) {
                datalist.innerHTML = pinCodes
                    .map((p) => `<option value="${EcoAPI.escapeHtml(p.pinCode)}">${EcoAPI.escapeHtml(p.pinCode)} (${p.total} complaints)</option>`)
                    .join('');
            }
        } catch (_err) {
            // ignore suggestion errors
        }
    }

    async function loadComplaintMarkers(shouldFitBounds = false, focusComplaintCode = null) {
        const pinCode = document.getElementById('filterPinCode').value.trim();
        const category = document.getElementById('filterCategory').value;
        const status = document.getElementById('filterStatus').value;

        try {
            const { complaints, counts } = await EcoAPI.fetchComplaints({
                pinCode,
                category,
                status
            });

            document.getElementById('countPending').textContent = `${counts.pending} Pending`;
            document.getElementById('countInProgress').textContent = `${counts.inProgress} In Progress`;
            document.getElementById('countVerified').textContent = `${counts.verified} Verified`;
            document.getElementById('visibleMarkersLabel').textContent = `Showing ${complaints.length} complaint${complaints.length === 1 ? '' : 's'}`;

            complaintLayer.clearLayers();
            markerIndex.clear();

            const positions = getAdjustedCoordinates(complaints);
            const bounds = [];

            complaints.forEach((c, i) => {
                const pos = positions[i];
                bounds.push(pos);
                const marker = L.marker(pos, {
                    icon: createComplaintIcon(c.status),
                    title: `${c.complaintCode} (${c.pinCode}) - ${c.status}`
                }).addTo(complaintLayer);

                marker.bindPopup(buildPopupHtml(c));
                markerIndex.set(c.complaintCode, marker);
            });

            if (focusComplaintCode && markerIndex.has(focusComplaintCode)) {
                const targetMarker = markerIndex.get(focusComplaintCode);
                map.setView(targetMarker.getLatLng(), 15);
                targetMarker.openPopup();
            } else if (shouldFitBounds && bounds.length > 0) {
                map.fitBounds(bounds, { padding: [45, 45], maxZoom: 15 });
            } else if (shouldFitBounds && EcoAPI.isValidPinCode(pinCode)) {
                try {
                    const geo = await EcoAPI.geocodePinCode(pinCode);
                    map.setView([geo.lat, geo.lng], 13);
                } catch (_e) {
                    // ignore
                }
            }

            const now = new Date().toLocaleTimeString();
            document.getElementById('liveSyncStatus').innerHTML = `<span class="live-dot"></span>Live Sync · Updated ${now}`;
        } catch (err) {
            document.getElementById('liveSyncStatus').textContent = `Sync error: ${err.message}`;
        }
    }

    window.applyMapFilters = (fitBounds = true) => {
        loadComplaintMarkers(fitBounds);
    };

    window.resetMapFilters = () => {
        document.getElementById('filterPinCode').value = '';
        document.getElementById('filterCategory').value = 'All';
        document.getElementById('filterStatus').value = 'All';
        loadComplaintMarkers(true);
    };

    window.verifyMapComplaint = async (id) => {
        try {
            await EcoAPI.verifyComplaint(id, 'Verified from cleanliness map.');
            await loadComplaintMarkers(false);
        } catch (err) {
            alert(err.message || 'Verification failed.');
        }
    };

    // Toggle existing dustbin & recycling markers
    const toggleDustbinsEl = document.getElementById('toggleDustbins');
    if (toggleDustbinsEl) {
        toggleDustbinsEl.addEventListener('change', () => {
            if (toggleDustbinsEl.checked) {
                map.addLayer(dustbinLayer);
            } else {
                map.removeLayer(dustbinLayer);
            }
        });
    }

    // Filter live inputs
    document.getElementById('filterCategory').addEventListener('change', () => loadComplaintMarkers(false));
    document.getElementById('filterStatus').addEventListener('change', () => loadComplaintMarkers(false));
    const pinFilterInput = document.getElementById('filterPinCode');
    pinFilterInput.addEventListener('input', () => {
        pinFilterInput.value = pinFilterInput.value.replace(/\D/g, '').slice(0, 6);
        if (pinFilterInput.value.length === 0 || pinFilterInput.value.length === 6) {
            loadComplaintMarkers(true);
        }
    });

    // Apply URL query parameters (e.g. ?pinCode=110001&complaint=ECO-123456)
    const urlParams = new URLSearchParams(window.location.search);
    const initialPin = urlParams.get('pinCode');
    const initialComplaint = urlParams.get('complaint');
    if (initialPin) {
        pinFilterInput.value = initialPin.replace(/\D/g, '').slice(0, 6);
    }

    renderStaticDustbinsAndCenters();
    refreshPinSuggestions();
    loadComplaintMarkers(true, initialComplaint);

    // Real-time refresh when complaints are submitted or statuses change
    EcoAPI.subscribeToComplaintUpdates((eventName) => {
        if (eventName !== 'poll') {
            refreshPinSuggestions();
        }
        loadComplaintMarkers(false);
    }, 6000);
});
