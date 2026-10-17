const path = require("path");
require("dotenv").config({ path: path.join(__dirname, "..", ".env") });

const app = require("./app");
const prisma = require("./config/prisma.js");
const { ensureDefaultAdminRoles } = require("./services/superadminBootstrap");

const PORT = process.env.PORT || 5000;

async function startServer() {
  try {

    await prisma.$connect();
    console.log("Database connected");
    await ensureDefaultAdminRoles();
    console.log("Default admin roles ensured");

    app.listen(PORT, () => {
      const twilio = require("./config/twilio");
      console.log(`Server running on port ${PORT}...`);
      console.log(`Twilio channels — WhatsApp: ${twilio.isWhatsAppEnabled() ? "on" : "off"}, SMS: ${twilio.isSmsEnabled() ? "on" : "off"}, Voice: ${twilio.isVoiceEnabled() ? "on" : "off"}`);
    });

    process.on("SIGINT", async () => {
      await prisma.$disconnect();
      process.exit(0);
    });

  } catch (error) {
    console.error("Server failed to start:", error);
    process.exit(1);
  }


}

startServer();