// server.js — VitaGlow Backend
// Secure payment processing with Razorpay

const express = require('express');
const Razorpay = require('razorpay');
const cors = require('cors');
require('dotenv').config();

// ─── Environment Check ───
console.log('🔑 RAZORPAY_KEY_ID:', process.env.RAZORPAY_KEY_ID ? '✅ Set' : '❌ Missing');
console.log('🌐 FRONTEND_URL:', process.env.FRONTEND_URL || 'https://vitaglowstore.com');

const app = express();
app.use(express.json());

// ─── CORS Configuration ───
const allowedOrigins = [
    'https://vitaglowstore.com',
    'https://www.vitaglowstore.com',
    'http://localhost:3000',
    'http://localhost:5500',
    'http://127.0.0.1:5500',
    process.env.FRONTEND_URL,
];

app.use(cors({
    origin: function (origin, callback) {
        // Allow requests with no origin (like mobile apps or curl)
        if (!origin) return callback(null, true);
        if (allowedOrigins.indexOf(origin) !== -1 || origin.includes('localhost') || origin.includes('netlify.app') || origin.includes('onrender.com')) {
            callback(null, true);
        } else {
            console.warn('⚠️ CORS blocked:', origin);
            callback(null, true); // Allow anyway for testing
        }
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
}));

// ─── Razorpay Client ───
const razorpay = new Razorpay({
    key_id: process.env.RAZORPAY_KEY_ID,
    key_secret: process.env.RAZORPAY_KEY_SECRET,
});

// ─── VitaGlow Product Database ───
const productData = {
    1: { name: 'Skin Whitening Cream', price: 1800, advance: 400, image: 'cream.jpg' },
    2: { name: 'Advanced Night Cream', price: 2000, advance: 400, image: 'advance.jpg' },
    3: { name: 'Skin Whitening Soap', price: 500, advance: 150, image: 'soap.jpg' },
    4: { name: 'Papaya Brightening Soap', price: 500, advance: 150, image: 'papaya.jpg' },
    5: { name: 'The Full Routine', price: 4000, advance: 1000, image: 'mega-combo.jpg' },
    6: { name: 'The Cream Duo', price: 3500, advance: 700, image: 'combo-creams.jpg' },
    7: { name: 'Night Repair System', price: 2200, advance: 500, image: 'combo-night.jpg' },
    8: { name: 'Daily Radiance Duo', price: 2000, advance: 400, image: 'combo-daily.jpg' },
    9: { name: 'Cleanse Duo', price: 899, advance: 200, image: 'combo-soaps.jpg' },
    10: { name: 'Repair Trio', price: 2700, advance: 600, image: 'combo-trio.jpg' },
};

// ─── Health Check ───
app.get('/', (req, res) => {
    res.status(200).json({
        status: 'success',
        message: '✅ VitaGlow Backend is running!',
        timestamp: new Date().toISOString(),
        endpoints: {
            health: 'GET /',
            createOrder: 'POST /create-order',
            products: 'GET /products',
        }
    });
});

// ─── Get Products ───
app.get('/products', (req, res) => {
    res.json({
        status: 'success',
        products: productData,
    });
});

// ─── Get Product by ID ───
app.get('/product/:id', (req, res) => {
    const id = parseInt(req.params.id);
    const product = productData[id];
    if (!product) {
        return res.status(404).json({ error: 'Product not found' });
    }
    res.json({
        status: 'success',
        product: { id, ...product },
    });
});

// ─── Create Order Endpoint ───
app.post('/create-order', async (req, res) => {
    const { cart, paymentMethod } = req.body;

    // Validate cart
    if (!cart || !Array.isArray(cart) || cart.length === 0) {
        return res.status(400).json({ error: 'Cart is empty or invalid' });
    }

    try {
        let amountToCharge = 0;
        let orderItems = [];
        let subtotal = 0;
        let advanceTotal = 0;

        cart.forEach(item => {
            const product = productData[item.id];
            if (!product) {
                console.warn(`⚠️ Unknown product ID: ${item.id}`);
                return;
            }

            const qty = item.quantity || 1;
            const itemTotal = product.price * qty;
            const itemAdvance = product.advance * qty;

            subtotal += itemTotal;
            advanceTotal += itemAdvance;

            orderItems.push({
                id: item.id,
                name: product.name,
                quantity: qty,
                price: product.price,
                advance: product.advance,
                image: product.image,
            });

            if (paymentMethod === 'cod') {
                amountToCharge += itemAdvance;
            } else {
                amountToCharge += itemTotal;
            }
        });

        if (amountToCharge === 0) {
            return res.status(400).json({ error: 'Invalid cart or zero amount' });
        }

        // Add COD delivery fee
        if (paymentMethod === 'cod') {
            amountToCharge += 200; // COD delivery fee
            subtotal += 200;
        }

        // Round to nearest integer (paise)
        const amountInPaise = Math.round(amountToCharge * 100);

        const options = {
            amount: amountInPaise,
            currency: "INR",
            receipt: `receipt_${Date.now()}`,
            notes: {
                paymentMethod: paymentMethod || 'full',
                itemCount: cart.length,
                items: JSON.stringify(orderItems),
                subtotal: subtotal,
                advanceTotal: advanceTotal,
            },
        };

        const order = await razorpay.orders.create(options);

        res.json({
            id: order.id,
            amount: order.amount,
            currency: order.currency,
            receipt: order.receipt,
            items: orderItems,
            subtotal: subtotal,
            advanceTotal: advanceTotal,
        });

    } catch (error) {
        console.error('❌ Razorpay Order Error:', error);
        res.status(500).json({
            error: 'Failed to create payment order',
            details: error.message,
        });
    }
});

// ─── Verify Payment (Optional Webhook) ───
app.post('/verify-payment', (req, res) => {
    const { razorpay_order_id, razorpay_payment_id, razorpay_signature } = req.body;

    // Generate signature for verification
    const crypto = require('crypto');
    const hmac = crypto.createHmac('sha256', process.env.RAZORPAY_KEY_SECRET);
    hmac.update(`${razorpay_order_id}|${razorpay_payment_id}`);
    const generatedSignature = hmac.digest('hex');

    if (generatedSignature === razorpay_signature) {
        res.json({ status: 'success', message: 'Payment verified successfully' });
    } else {
        res.status(400).json({ status: 'error', message: 'Invalid signature' });
    }
});

// ─── Error Handling Middleware ───
app.use((err, req, res, next) => {
    console.error('❌ Server Error:', err);
    res.status(500).json({
        error: 'Internal Server Error',
        message: err.message,
    });
});

// ─── 404 Handler ───
app.use((req, res) => {
    res.status(404).json({ error: 'Endpoint not found' });
});

// ─── Start Server ───
const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
    console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
    console.log(`🚀 VitaGlow Backend running on port ${PORT}`);
    console.log(`🌐 Health Check: http://localhost:${PORT}/`);
    console.log(`📦 ${Object.keys(productData).length} products loaded`);
    console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
});