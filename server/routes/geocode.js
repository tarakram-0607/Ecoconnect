const express = require('express');

const router = express.Router();

// Regional Indian PIN prefix centroids for instant offline/fallback map centering
const PIN_PREFIX_CENTERS = {
    '110': { lat: 28.6139, lng: 77.2090, label: 'New Delhi' },
    '122': { lat: 28.4595, lng: 77.0266, label: 'Gurugram' },
    '201': { lat: 28.5355, lng: 77.3910, label: 'Noida' },
    '302': { lat: 26.9124, lng: 75.7873, label: 'Jaipur' },
    '380': { lat: 23.0225, lng: 72.5714, label: 'Ahmedabad' },
    '400': { lat: 19.0760, lng: 72.8777, label: 'Mumbai' },
    '411': { lat: 18.5204, lng: 73.8567, label: 'Pune' },
    '500': { lat: 17.3850, lng: 78.4867, label: 'Hyderabad' },
    '520': { lat: 16.5062, lng: 80.6480, label: 'Vijayawada' },
    '522': { lat: 16.3067, lng: 80.4365, label: 'Guntur' },
    '530': { lat: 17.6868, lng: 83.2185, label: 'Visakhapatnam' },
    '533': { lat: 16.9891, lng: 82.2475, label: 'Kakinada' },
    '560': { lat: 12.9716, lng: 77.5946, label: 'Bengaluru' },
    '600': { lat: 13.0827, lng: 80.2707, label: 'Chennai' },
    '641': { lat: 11.0168, lng: 76.9558, label: 'Coimbatore' },
    '682': { lat: 9.9312, lng: 76.2673, label: 'Kochi' },
    '700': { lat: 22.5726, lng: 88.3639, label: 'Kolkata' },
    '751': { lat: 20.2961, lng: 85.8245, label: 'Bhubaneswar' },
    '800': { lat: 25.5941, lng: 85.1376, label: 'Patna' }
};

const ZONE_CENTERS = {
    '1': { lat: 28.6139, lng: 77.2090, label: 'Northern India Zone' },
    '2': { lat: 26.8467, lng: 80.9462, label: 'Uttar Pradesh / Uttarakhand Zone' },
    '3': { lat: 23.0225, lng: 72.5714, label: 'Western India Zone' },
    '4': { lat: 19.0760, lng: 72.8777, label: 'Maharashtra / MP Zone' },
    '5': { lat: 17.3850, lng: 78.4867, label: 'Andhra / Telangana / Karnataka Zone' },
    '6': { lat: 13.0827, lng: 80.2707, label: 'Tamil Nadu / Kerala Zone' },
    '7': { lat: 22.5726, lng: 88.3639, label: 'Eastern India Zone' },
    '8': { lat: 25.5941, lng: 85.1376, label: 'Bihar / Jharkhand Zone' }
};

function getFallbackPinCenter(pinCode) {
    const prefix3 = pinCode.slice(0, 3);
    const subDigits = parseInt(pinCode.slice(3), 10);
    // Deterministic small offset within ~3km based on last 3 digits
    const latOffset = ((subDigits % 31) - 15) * 0.0018;
    const lngOffset = ((Math.floor(subDigits / 31) % 31) - 15) * 0.0018;

    const base = PIN_PREFIX_CENTERS[prefix3] || ZONE_CENTERS[pinCode[0]] || {
        lat: 28.6139,
        lng: 77.2090,
        label: 'India'
    };

    return {
        lat: Number((base.lat + latOffset).toFixed(6)),
        lng: Number((base.lng + lngOffset).toFixed(6)),
        label: `${base.label} (PIN ${pinCode})`,
        source: 'pincode_region_fallback'
    };
}

router.get('/pincode/:pinCode', async (req, res) => {
    const pinCode = String(req.params.pinCode || '').trim();
    if (!/^\d{6}$/.test(pinCode)) {
        return res.status(400).json({ error: 'PIN code must be exactly 6 digits.' });
    }

    try {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 2500);
        const url = `https://nominatim.openstreetmap.org/search?postalcode=${encodeURIComponent(pinCode)}&countrycodes=in&format=json&limit=1`;
        const response = await fetch(url, {
            signal: controller.signal,
            headers: {
                'User-Agent': 'EcoConnect-CleanlinessMap/1.0'
            }
        });
        clearTimeout(timeout);

        if (response.ok) {
            const results = await response.json();
            if (Array.isArray(results) && results.length > 0) {
                const match = results[0];
                return res.json({
                    pinCode,
                    lat: Number(parseFloat(match.lat).toFixed(6)),
                    lng: Number(parseFloat(match.lon).toFixed(6)),
                    label: match.display_name || `PIN ${pinCode}`,
                    source: 'nominatim'
                });
            }
        }
    } catch (_err) {
        // Gracefully fall through to regional centroid fallback
    }

    const fallback = getFallbackPinCenter(pinCode);
    return res.json({
        pinCode,
        ...fallback
    });
});

module.exports = router;
