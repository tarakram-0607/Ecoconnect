const mongoose = require('mongoose');

const COMPLAINT_CATEGORIES = [
    'Overflowing Dustbin',
    'Plastic Waste Accumulation',
    'Damaged Dustbin',
    'Illegal Dumping',
    'Other'
];

const COMPLAINT_STATUSES = [
    'Pending',
    'In Progress',
    'Awaiting Verification',
    'Verified'
];

function getStatusColor(status) {
    switch (status) {
        case 'Verified':
            return 'green';
        case 'In Progress':
        case 'Awaiting Verification':
            return 'blue';
        case 'Pending':
        default:
            return 'red';
    }
}

const statusHistorySchema = new mongoose.Schema(
    {
        status: {
            type: String,
            enum: COMPLAINT_STATUSES,
            required: true
        },
        updatedByRole: {
            type: String,
            enum: ['citizen', 'admin', 'system'],
            required: true
        },
        note: {
            type: String,
            default: ''
        },
        timestamp: {
            type: Date,
            default: Date.now
        }
    },
    { _id: false }
);

const complaintSchema = new mongoose.Schema(
    {
        complaintCode: {
            type: String,
            required: true,
            unique: true,
            index: true
        },
        pinCode: {
            type: String,
            required: [true, 'A 6-digit PIN code is required'],
            trim: true,
            match: [/^\d{6}$/, 'PIN code must be exactly 6 digits'],
            index: true
        },
        category: {
            type: String,
            required: [true, 'Complaint category is required'],
            enum: COMPLAINT_CATEGORIES
        },
        locationName: {
            type: String,
            required: [true, 'Location address or landmark is required'],
            trim: true,
            maxlength: 200
        },
        description: {
            type: String,
            default: '',
            trim: true,
            maxlength: 1000
        },
        photoUrl: {
            type: String,
            required: [true, 'Photograph proof is required']
        },
        coordinates: {
            lat: {
                type: Number,
                required: [true, 'Latitude coordinate is required'],
                min: [-90, 'Latitude must be >= -90'],
                max: [90, 'Latitude must be <= 90']
            },
            lng: {
                type: Number,
                required: [true, 'Longitude coordinate is required'],
                min: [-180, 'Longitude must be >= -180'],
                max: [180, 'Longitude must be <= 180']
            }
        },
        locationSource: {
            type: String,
            enum: ['gps', 'manual_map', 'pincode_lookup'],
            default: 'manual_map'
        },
        status: {
            type: String,
            enum: COMPLAINT_STATUSES,
            default: 'Pending',
            index: true
        },
        citizenName: {
            type: String,
            required: true,
            trim: true
        },
        citizenPhone: {
            type: String,
            required: true,
            trim: true,
            index: true
        },
        authorityNotes: {
            type: String,
            default: '',
            trim: true
        },
        verifiedAt: {
            type: Date,
            default: null
        },
        coinsAwarded: {
            type: Number,
            default: 0,
            min: 0
        },
        statusHistory: {
            type: [statusHistorySchema],
            default: []
        }
    },
    {
        timestamps: true,
        toJSON: {
            virtuals: true,
            transform: (_doc, ret) => {
                ret.id = ret._id.toString();
                ret.markerColor = getStatusColor(ret.status);
                return ret;
            }
        },
        toObject: { virtuals: true }
    }
);

complaintSchema.virtual('markerColor').get(function () {
    return getStatusColor(this.status);
});

const Complaint = mongoose.model('Complaint', complaintSchema);

module.exports = {
    Complaint,
    COMPLAINT_CATEGORIES,
    COMPLAINT_STATUSES,
    getStatusColor
};
