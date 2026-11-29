// Shared EcoConnect API client, auth helpers, and live SSE sync

(function (global) {
    const STATUS_META = {
        Pending: {
            label: 'Pending Cleaning',
            shortLabel: 'Pending',
            badgeClass: 'badge-red',
            markerColor: 'red',
            hexColor: '#E53E3E',
            icon: 'fa-triangle-exclamation'
        },
        'In Progress': {
            label: 'Cleaning In Progress',
            shortLabel: 'In Progress',
            badgeClass: 'badge-blue',
            markerColor: 'blue',
            hexColor: '#3182CE',
            icon: 'fa-broom'
        },
        'Awaiting Verification': {
            label: 'Cleaned (Awaiting Citizen Verification)',
            shortLabel: 'Awaiting Verification',
            badgeClass: 'badge-blue',
            markerColor: 'blue',
            hexColor: '#2B6CB0',
            icon: 'fa-clipboard-check'
        },
        Verified: {
            label: 'Completed & Citizen Verified',
            shortLabel: 'Verified',
            badgeClass: 'badge-green',
            markerColor: 'green',
            hexColor: '#38A169',
            icon: 'fa-circle-check'
        }
    };

    function escapeHtml(value) {
        return String(value ?? '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    function getStatusMeta(status) {
        return STATUS_META[status] || STATUS_META.Pending;
    }

    function isValidPinCode(pin) {
        return /^\d{6}$/.test(String(pin || '').trim());
    }

    function getCitizenUser() {
        try {
            const raw = localStorage.getItem('ecoUser');
            return raw ? JSON.parse(raw) : null;
        } catch (_e) {
            return null;
        }
    }

    function getCitizenToken() {
        return localStorage.getItem('ecoToken');
    }

    function getAdminToken() {
        return localStorage.getItem('ecoAdminToken');
    }

    async function parseJsonResponse(res) {
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
            const err = new Error(data.error || `Request failed (${res.status})`);
            err.status = res.status;
            throw err;
        }
        return data;
    }

    async function loginCitizen(phone, name) {
        const res = await fetch('/api/auth/citizen', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ phone, name })
        });
        const data = await parseJsonResponse(res);
        localStorage.setItem('ecoUser', JSON.stringify(data.user));
        localStorage.setItem('ecoToken', data.token);
        return data;
    }

    async function ensureCitizenSession() {
        const user = getCitizenUser();
        if (!user || !user.phone) return null;
        const existingToken = getCitizenToken();
        if (existingToken) return { user, token: existingToken };
        try {
            return await loginCitizen(user.phone, user.name || 'Eco Warrior');
        } catch (_err) {
            return null;
        }
    }

    async function loginAdmin(username, password) {
        const res = await fetch('/api/auth/admin', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ username, password })
        });
        const data = await parseJsonResponse(res);
        localStorage.setItem('ecoAdmin', 'true');
        localStorage.setItem('ecoAdminToken', data.token);
        return data;
    }

    async function fetchComplaints(filters = {}) {
        const params = new URLSearchParams();
        Object.entries(filters).forEach(([key, val]) => {
            if (val !== undefined && val !== null && String(val).trim() !== '' && val !== 'All') {
                params.set(key, String(val).trim());
            }
        });
        const queryStr = params.toString();
        const res = await fetch(`/api/complaints${queryStr ? `?${queryStr}` : ''}`);
        return parseJsonResponse(res);
    }

    async function fetchPinCodes() {
        const res = await fetch('/api/complaints/pincodes');
        return parseJsonResponse(res);
    }

    async function geocodePinCode(pinCode) {
        const res = await fetch(`/api/geocode/pincode/${encodeURIComponent(String(pinCode).trim())}`);
        return parseJsonResponse(res);
    }

    function syncLocalUserBalance(ecoCoins, ecoScore) {
        const user = getCitizenUser();
        if (!user) return;
        if (typeof ecoCoins === 'number') user.ecoCoins = ecoCoins;
        if (typeof ecoScore === 'number') user.ecoScore = ecoScore;
        localStorage.setItem('ecoUser', JSON.stringify(user));
    }

    async function fetchMe() {
        const session = await ensureCitizenSession();
        if (!session || !session.token) return null;
        const res = await fetch('/api/auth/me', {
            headers: { Authorization: `Bearer ${session.token}` }
        });
        const data = await parseJsonResponse(res);
        if (data.user) {
            localStorage.setItem('ecoUser', JSON.stringify(data.user));
        }
        return data.user;
    }

    async function redeemCoins(coins, itemName) {
        const session = await ensureCitizenSession();
        if (!session || !session.token) {
            throw new Error('Please log in as a citizen to redeem Eco Coins.');
        }
        const res = await fetch('/api/auth/redeem', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${session.token}`
            },
            body: JSON.stringify({ coins, itemName })
        });
        const data = await parseJsonResponse(res);
        syncLocalUserBalance(data.ecoCoins, data.ecoScore);
        return data;
    }

    async function submitComplaint(formData) {
        const session = await ensureCitizenSession();
        if (!session || !session.token) {
            throw new Error('Please log in as a citizen to submit a complaint.');
        }
        const res = await fetch('/api/complaints', {
            method: 'POST',
            headers: {
                Authorization: `Bearer ${session.token}`
            },
            body: formData
        });
        const data = await parseJsonResponse(res);
        syncLocalUserBalance(data.ecoCoins, data.ecoScore);
        notifyLocalUpdate('complaint:created', data);
        return data;
    }

    async function updateComplaintStatus(id, status, authorityNotes = '') {
        const token = getAdminToken();
        if (!token) {
            throw new Error('Admin session expired. Please log in to the Admin Portal again.');
        }
        const res = await fetch(`/api/complaints/${encodeURIComponent(id)}/status`, {
            method: 'PATCH',
            headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${token}`
            },
            body: JSON.stringify({ status, authorityNotes })
        });
        const data = await parseJsonResponse(res);
        syncLocalUserBalance(data.ecoCoins, data.ecoScore);
        notifyLocalUpdate('complaint:updated', data);
        return data;
    }

    async function verifyComplaint(id, note = '') {
        const session = await ensureCitizenSession();
        if (!session || !session.token) {
            throw new Error('Please log in as the reporting citizen to verify resolution.');
        }
        const res = await fetch(`/api/complaints/${encodeURIComponent(id)}/verify`, {
            method: 'PATCH',
            headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${session.token}`
            },
            body: JSON.stringify({ note })
        });
        const data = await parseJsonResponse(res);
        syncLocalUserBalance(data.ecoCoins, data.ecoScore);
        notifyLocalUpdate('complaint:updated', data);
        return data;
    }

    let channel = null;
    try {
        if ('BroadcastChannel' in window) {
            channel = new BroadcastChannel('ecoconnect-complaints');
        }
    } catch (_e) {
        channel = null;
    }

    function notifyLocalUpdate(eventName, payload) {
        if (channel) {
            channel.postMessage({ eventName, payload, timestamp: Date.now() });
        }
        try {
            localStorage.setItem('ecoComplaintSync', String(Date.now()));
        } catch (_e) {
            // ignore storage errors
        }
    }

    function subscribeToComplaintUpdates(onUpdate, pollIntervalMs = 8000) {
        let eventSource = null;
        let pollTimer = null;

        const trigger = (eventName, payload) => {
            if (typeof onUpdate === 'function') {
                onUpdate(eventName, payload);
            }
        };

        if ('EventSource' in window) {
            eventSource = new EventSource('/api/complaints/stream');
            eventSource.addEventListener('complaint:created', (e) => {
                trigger('complaint:created', JSON.parse(e.data || '{}'));
            });
            eventSource.addEventListener('complaint:updated', (e) => {
                trigger('complaint:updated', JSON.parse(e.data || '{}'));
            });
        }

        const onChannelMessage = (e) => {
            if (e && e.data) {
                trigger(e.data.eventName || 'complaint:updated', e.data.payload || {});
            }
        };
        if (channel) {
            channel.addEventListener('message', onChannelMessage);
        }

        const onStorage = (e) => {
            if (e.key === 'ecoComplaintSync') {
                trigger('complaint:sync', {});
            }
        };
        window.addEventListener('storage', onStorage);

        if (pollIntervalMs > 0) {
            pollTimer = setInterval(() => {
                trigger('poll', {});
            }, pollIntervalMs);
        }

        return () => {
            if (eventSource) eventSource.close();
            if (channel) channel.removeEventListener('message', onChannelMessage);
            window.removeEventListener('storage', onStorage);
            if (pollTimer) clearInterval(pollTimer);
        };
    }

    async function getChatbotStatus() {
        const res = await fetch('/api/chatbot/status');
        return parseJsonResponse(res);
    }

    async function askChatbot(message, history = []) {
        const session = await ensureCitizenSession();
        const headers = { 'Content-Type': 'application/json' };
        if (session && session.token) {
            headers.Authorization = `Bearer ${session.token}`;
        }
        const res = await fetch('/api/chatbot', {
            method: 'POST',
            headers,
            body: JSON.stringify({ message, history })
        });
        return parseJsonResponse(res);
    }

    global.EcoAPI = {
        escapeHtml,
        getStatusMeta,
        isValidPinCode,
        getCitizenUser,
        getCitizenToken,
        getAdminToken,
        loginCitizen,
        ensureCitizenSession,
        fetchMe,
        redeemCoins,
        loginAdmin,
        fetchComplaints,
        fetchPinCodes,
        geocodePinCode,
        submitComplaint,
        updateComplaintStatus,
        verifyComplaint,
        getChatbotStatus,
        askChatbot,
        subscribeToComplaintUpdates
    };
})(window);
