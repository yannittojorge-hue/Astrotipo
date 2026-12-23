// api/save_lead.js
// Guarda en Brevo a quien terminó el test y lo suma a la lista de Astrotipo
// (la que dispara la secuencia de emails).
import { guardarContacto, BASE_URL, brevoKey, emailNorm } from "./_lib.js";

// Si ya recibió el pedido de opinión (ASTRO_PASO 9 o 10) no se reinicia, para no mandárselo de nuevo
async function yaPidioOpinion(email) {
  try {
    const k = brevoKey(); if (!k) return false;
    const r = await fetch(`https://api.brevo.com/v3/contacts/${encodeURIComponent(emailNorm(email))}`, { headers: { "api-key": k } });
    if (!r.ok) return false;
    const j = await r.json();
    return Number((j.attributes || {}).ASTRO_PASO) >= 9;
  } catch { return false; }
}

export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });

  const { email, nombre, r } = req.body || {};
  if (!email || !nombre || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(email))) {
    return res.status(400).json({ error: "Faltan campos requeridos" });
  }

  const listId = Number(process.env.BREVO_LIST_ID);
  if (!listId) {
    console.error("Falta BREVO_LIST_ID en Vercel: el contacto no se guarda en ninguna lista");
  }

  // Link personal para los emails: vuelve a la pantalla de pago con su resultado
  // cargado, sin repetir el test.
  const rLimpio = /^[A-Za-z0-9_-]{10,900}$/.test(String(r || "")) ? String(r) : "";
  const link = rLimpio ? `${BASE_URL}/?r=${rLimpio}&utm_source=brevo&utm_medium=email&utm_campaign=secuencia_astrotipo` : BASE_URL;

  const atr = {
    NOMBRE: String(nombre).trim().slice(0, 60),
    ASTRO_LINK: link,
    // Arranca (o reinicia) el seguimiento por email: ver _seguimiento.js
    ASTRO_FECHA: new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 10),
    ASTRO_PASO: 0,
  };
  if (await yaPidioOpinion(email)) delete atr.ASTRO_PASO;
  const ok = await guardarContacto(String(email), atr, listId ? [listId] : undefined);

  // Nunca bloquea a la persona: si Brevo falla, queda en los logs de Vercel
  return res.status(200).json({ ok });
}
