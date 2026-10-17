const { OAuth2Client } = require("google-auth-library");

let client = null;

function getClient() {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  if (!clientId) return null;
  if (!client) client = new OAuth2Client(clientId);
  return client;
}

function isConfigured() {
  return Boolean(process.env.GOOGLE_CLIENT_ID);
}

async function verifyGoogleIdToken(idToken) {
  const oauth = getClient();
  if (!oauth) {
    const err = new Error("Google sign-in is not configured on the server");
    err.statusCode = 503;
    throw err;
  }

  const ticket = await oauth.verifyIdToken({
    idToken: String(idToken),
    audience: process.env.GOOGLE_CLIENT_ID,
  });

  const payload = ticket.getPayload();
  if (!payload?.sub) {
    const err = new Error("Invalid Google token");
    err.statusCode = 401;
    throw err;
  }

  return {
    googleId: payload.sub,
    email: payload.email ? String(payload.email).toLowerCase() : null,
    name: payload.name ? String(payload.name).trim() : null,
    emailVerified: Boolean(payload.email_verified),
  };
}

module.exports = {
  isConfigured,
  verifyGoogleIdToken,
};
