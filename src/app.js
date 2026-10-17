const path = require("path");
require("dotenv").config({ path: path.join(__dirname, "..", ".env") });

const express = require("express");
const categoryRoutes = require("./routes/categoryRoutes");
const collectionRoutes = require("./routes/collectionRoutes");
const colorRoutes = require("./routes/colorRoutes");
const sizeRoutes = require("./routes/sizeRoutes");
const designRoutes = require("./routes/designRoutes");
const fabricRoutes = require("./routes/fabricRoutes");
const styleRoutes = require("./routes/styleRoutes");
const storeRoutes = require("./routes/storeRoutes");
const weaveRoutes = require("./routes/weaveRoutes");
const productRoutes = require("./routes/productRoutes");
const inventoryRoutes = require("./routes/inventoryRoutes");
const uploadRoutes = require("./routes/uploadRoutes");
const cors = require("cors");
const craftRoutes = require("./routes/craftRoutes");
const authRoutes = require("./routes/authRoutes");
const addressRoutes = require("./routes/addressRoutes");
const orderRoutes = require("./routes/orderRoutes");
const cartRoutes = require("./routes/cartRoutes");
const adminRoutes = require("./routes/adminRoutes");
const wishlistRoutes = require("./routes/wishlistRoutes");
const stockAlertRoutes = require("./routes/stockAlertRoutes");
const reviewRoutes = require("./routes/reviewRoutes");
const searchRoutes = require("./routes/searchRoutes");
const campaignRoutes = require("./routes/campaignRoutes");
const inquiryRoutes = require("./routes/inquiryRoutes");
const customizationRoutes = require("./routes/customizationRoutes");
const couponRoutes = require("./routes/couponRoutes");
const chatRoutes = require("./routes/chatRoutes");

const app = express();

const Router = express.Router();

app.use(cors());
app.use(express.json());

app.use("/dcc/uploads", express.static(path.join(__dirname, "..", "public", "uploads")));


app.use("/dcc/categories", categoryRoutes);
app.use("/dcc/collections", collectionRoutes);
app.use("/dcc/colors", colorRoutes);
app.use("/dcc/crafts", craftRoutes);
app.use("/dcc/sizes", sizeRoutes);
app.use("/dcc/designs", designRoutes);
app.use("/dcc/fabrics", fabricRoutes);
app.use("/dcc/styles", styleRoutes);
app.use("/dcc/stores", storeRoutes);
app.use("/dcc/weaves", weaveRoutes);
app.use("/dcc/products", productRoutes);
app.use("/dcc/inventory", inventoryRoutes);
app.use("/dcc/upload", uploadRoutes);
app.use("/dcc/auth", authRoutes);
app.use("/dcc/addresses", addressRoutes);
app.use("/dcc/orders", orderRoutes);
app.use("/dcc/cart", cartRoutes);
app.use("/dcc/admin", adminRoutes);
app.use("/dcc/wishlist", wishlistRoutes);
app.use("/dcc/stock-alerts", stockAlertRoutes);
app.use("/dcc/reviews", reviewRoutes);
app.use("/dcc/search", searchRoutes);
app.use("/dcc/campaigns", campaignRoutes);
app.use("/dcc/inquiries", inquiryRoutes);
app.use("/dcc/customizations", customizationRoutes);
app.use("/dcc/coupons", couponRoutes);
app.use("/dcc/chat", chatRoutes);

module.exports = app;