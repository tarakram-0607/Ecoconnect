// Initialize mock data for the application

function initDemoData() {
    // Check if data already exists
    if (!localStorage.getItem('ecoDustbins')) {
        const dustbins = [
            { id: 1, lat: 28.6139, lng: 77.2090, type: 'Plastic', status: 'Normal', fillLevel: 40 },
            { id: 2, lat: 28.6150, lng: 77.2100, type: 'General', status: 'Overflowing', fillLevel: 95 },
            { id: 3, lat: 28.6120, lng: 77.2080, type: 'E-Waste', status: 'Normal', fillLevel: 20 },
            { id: 4, lat: 28.6160, lng: 77.2150, type: 'Plastic', status: 'Full', fillLevel: 85 }
        ];
        localStorage.setItem('ecoDustbins', JSON.stringify(dustbins));
    }

    if (!localStorage.getItem('ecoCenters')) {
        const centers = [
            { name: "GreenRecycle Hub", address: "Sector 14, Main Road", contact: "+91 9876543210", types: ["Plastic", "Paper"] },
            { name: "EcoDispose Tech", address: "Industrial Area Phase 2", contact: "+91 8765432109", types: ["E-Waste", "Metal"] },
            { name: "PurePlastic Solutions", address: "City Center Square", contact: "+91 7654321098", types: ["PET", "HDPE"] }
        ];
        localStorage.setItem('ecoCenters', JSON.stringify(centers));
    }

    if (!localStorage.getItem('ecoReports')) {
        localStorage.setItem('ecoReports', JSON.stringify([]));
    }
}

// Call on script load
initDemoData();
