const mongoose = require('mongoose');

const userSchema = new mongoose.Schema(
    {
        name: {
            type: String,
            required: true,
            trim: true
        },
        phone: {
            type: String,
            trim: true,
            sparse: true,
            unique: true
        },
        username: {
            type: String,
            trim: true,
            sparse: true,
            unique: true
        },
        role: {
            type: String,
            enum: ['citizen', 'admin'],
            default: 'citizen'
        },
        ecoCoins: {
            type: Number,
            default: 0,
            min: 0
        },
        ecoScore: {
            type: Number,
            default: 0,
            min: 0
        }
    },
    {
        timestamps: true
    }
);

const User = mongoose.model('User', userSchema);

module.exports = User;
