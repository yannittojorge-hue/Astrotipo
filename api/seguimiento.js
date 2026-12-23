// api/seguimiento.js
// Lo llama el cron de Vercel una vez por día (ver vercel.json).
// Recorre la lista de Astrotipo en Brevo y manda el email que le toca a cada uno.
// Mientras ACTIVO sea false (en _seguimiento.js) solo simula y devuelve el resumen.
import { ACTIVO, TOPE_DIARIO, armarEmail, siguientePaso } from "./_seguimiento.js";

// Pedido de opinión (una sola vez) a quienes compraron. Se marca con ASTRO_PASO = 9.
const OPINION_ACTIVO = true;
function emailOpinion(nombre) {
  const n = String(nombre || "").trim().split(/\s+/)[0];
  const esc = t => String(t).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const p = t => `<p style="margin:0 0 14px 0;font-size:16px;line-height:1.55;color:#1E2442;">${t}</p>`;
  return {
    asunto: "¿Qué te pareció tu reporte?",
    html: `<div style="font-family:Arial,Helvetica,sans-serif;max-width:560px;margin:0 auto;padding:24px 20px;">` +
      p(n ? `Hola, ${esc(n)}:` : "Hola:") +
      p("Hace un tiempo compraste tu reporte de Astrotipo y nos gustaría saber qué te pareció.") +
      p("¿Te sentiste identificada o identificado? ¿Hubo algo que te sorprendió o que te sirvió?") +
      p("Con dos o tres líneas alcanza. Solo tenés que responder este email.") +
      p("Si nos das permiso, podemos publicar tu comentario en la página con tu nombre de pila (sin apellido ni foto). Si preferís que quede entre nosotros, avisanos y no lo publicamos.") +
      p("Gracias por confiar en nosotros.") +
      p("El equipo de Astrotipo<br>hola@astrotipo.com.ar") + `</div>`,
  };
}

// Pedido de permiso para publicar un comentario (una sola vez, aprobado por Jor caso por caso).
// Se manda solo si la persona ya recibió el pedido de opinión (ASTRO_PASO = 9) y queda marcada con ASTRO_PASO = 10.
const PERMISOS = ["victor23silva@yahoo.com.ar"];
function emailPermiso(nombre) {
  const n = String(nombre || "").trim().split(/\s+/)[0];
  const esc = t => String(t).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const p = t => `<p style="margin:0 0 14px 0;font-size:16px;line-height:1.55;color:#1E2442;">${t}</p>`;
  return {
    asunto: n ? `${n}, gracias por tu comentario` : "Gracias por tu comentario",
    html: `<div style="font-family:Arial,Helvetica,sans-serif;max-width:560px;margin:0 auto;padding:24px 20px;">` +
      p(n ? `Hola, ${esc(n)}:` : "Hola:") +
      p("Gracias por tu respuesta. Nos alegra mucho que el reporte te haya servido.") +
      p("¿Nos das permiso para publicar tu comentario en la página, solo con tu nombre de pila (sin apellido ni foto)? Con responder \"sí\" a este email alcanza.") +
      p("Si preferís que quede entre nosotros, no hay ningún problema.") +
      p("El equipo de Astrotipo<br>hola@astrotipo.com.ar") + `</div>`,
  };
}

const hoyAR = () => new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 10); // fecha de Argentina

async function contactosDeLaLista(apiKey, listId) {
  const todos = [];
  for (let offset = 0; offset < 20000; offset += 500) {
    const r = await fetch(`https://api.brevo.com/v3/contacts/lists/${listId}/contacts?limit=500&offset=${offset}`, { headers: { "api-key": apiKey } });
    if (!r.ok) throw new Error("Brevo no devolvió la lista: " + r.status);
    const j = await r.json();
    todos.push(...(j.contacts || []));
    if (!j.contacts || j.contacts.length < 500) break;
  }
  return todos;
}

export default async function handler(req, res) {
  const secreto = process.env.CRON_SECRET;
  if (secreto && req.headers.authorization !== `Bearer ${secreto}`) return res.status(401).json({ error: "No autorizado" });

  const apiKey = process.env.BREVO_API_KEY, listId = Number(process.env.BREVO_LIST_ID);
  if (!apiKey || !listId) return res.status(500).json({ error: "Falta BREVO_API_KEY o BREVO_LIST_ID" });
  const enviar = ACTIVO && !(req.query && req.query.simular);
  const hoy = hoyAR();

  try {
    const todos = await contactosDeLaLista(apiKey, listId);
    // Foto de cómo va la secuencia: último email recibido por cada contacto, compras y bajas
    const estado = { total: todos.length, bajas: 0, compraron: 0, ultimoEmail: {} };
    for (const c of todos) {
      const a = c.attributes || {};
      if (c.emailBlacklisted) estado.bajas++;
      if (String(a.ASTRO_COMPRO || "").toUpperCase() === "SI") estado.compraron++;
      const k = String(Number(a.ASTRO_PASO) || 0);
      estado.ultimoEmail[k] = (estado.ultimoEmail[k] || 0) + 1;
    }
    const opinion = todos.filter(c => !c.emailBlacklisted && String((c.attributes || {}).ASTRO_COMPRO || "").toUpperCase() === "SI" && Number((c.attributes || {}).ASTRO_PASO) < 9);
    const permisos = todos.filter(c => !c.emailBlacklisted && PERMISOS.includes(String(c.email).toLowerCase()) && Number((c.attributes || {}).ASTRO_PASO) === 9);
    const contactos = todos
      .filter(c => !c.emailBlacklisted)
      .map(c => ({ email: c.email, attrs: c.attributes || {}, paso: siguientePaso(c.attributes, hoy) }))
      .filter(c => c.paso > 0)
      // Primero los más recientes: son los que más chances tienen de comprar
      .sort((a, b) => String(b.attrs.ASTRO_FECHA || "").localeCompare(String(a.attrs.ASTRO_FECHA || "")));

    const resumen = { hoy, enviar, pendientes: contactos.length, porPaso: {}, enviados: 0, errores: 0, estado, opinionPendientes: OPINION_ACTIVO ? opinion.length : 0, opinionEnviados: 0, permisosPendientes: permisos.length, permisosEnviados: 0 };
    for (const c of contactos) resumen.porPaso[c.paso] = (resumen.porPaso[c.paso] || 0) + 1;
    if (!enviar) return res.status(200).json(resumen);

    for (const c of contactos.slice(0, TOPE_DIARIO)) {
      const mail = armarEmail(c.paso, { email: c.email, nombre: c.attrs.NOMBRE, link: c.attrs.ASTRO_LINK });
      if (!mail) continue;
      // Se marca antes de mandar: si algo falla a la mitad, nadie recibe dos veces el mismo email
      const marca = await fetch(`https://api.brevo.com/v3/contacts/${encodeURIComponent(c.email)}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json", "api-key": apiKey },
        body: JSON.stringify({ attributes: { ASTRO_PASO: c.paso, ASTRO_ENVIO: hoy } }),
      });
      if (marca.status !== 204) { resumen.errores++; console.error("No se pudo marcar el paso:", c.email, marca.status, await marca.text().catch(() => "")); continue; }
      const r = await fetch("https://api.brevo.com/v3/smtp/email", {
        method: "POST",
        headers: { "Content-Type": "application/json", "api-key": apiKey },
        body: JSON.stringify({
          sender: { name: "Astrotipo", email: "hola@astrotipo.com.ar" },
          to: [{ email: c.email, name: String(c.attrs.NOMBRE || "").slice(0, 60) || undefined }],
          replyTo: { email: "hola@astrotipo.com.ar", name: "Astrotipo" },
          subject: mail.asunto,
          htmlContent: mail.html,
          tags: ["seguimiento-astrotipo", "seguimiento-" + c.paso],
        }),
      });
      if (r.status === 201 || r.status === 200) resumen.enviados++;
      else { resumen.errores++; console.error("Brevo no mandó el seguimiento:", c.email, r.status, await r.text().catch(() => "")); }
    }
    if (OPINION_ACTIVO) for (const c of opinion) {
      const mail = emailOpinion((c.attributes || {}).NOMBRE);
      const marca = await fetch(`https://api.brevo.com/v3/contacts/${encodeURIComponent(c.email)}`, {
        method: "PUT", headers: { "Content-Type": "application/json", "api-key": apiKey },
        body: JSON.stringify({ attributes: { ASTRO_PASO: 9, ASTRO_ENVIO: hoy } }),
      });
      if (marca.status !== 204) { resumen.errores++; continue; }
      const r = await fetch("https://api.brevo.com/v3/smtp/email", {
        method: "POST", headers: { "Content-Type": "application/json", "api-key": apiKey },
        body: JSON.stringify({
          sender: { name: "Astrotipo", email: "hola@astrotipo.com.ar" },
          to: [{ email: c.email }], replyTo: { email: "hola@astrotipo.com.ar", name: "Astrotipo" },
          subject: mail.asunto, htmlContent: mail.html, tags: ["opinion-astrotipo"],
        }),
      });
      if (r.status === 201 || r.status === 200) resumen.opinionEnviados++; else resumen.errores++;
    }
    for (const c of permisos) {
      const mail = emailPermiso((c.attributes || {}).NOMBRE);
      const marca = await fetch(`https://api.brevo.com/v3/contacts/${encodeURIComponent(c.email)}`, {
        method: "PUT", headers: { "Content-Type": "application/json", "api-key": apiKey },
        body: JSON.stringify({ attributes: { ASTRO_PASO: 10, ASTRO_ENVIO: hoy } }),
      });
      if (marca.status !== 204) { resumen.errores++; continue; }
      const r = await fetch("https://api.brevo.com/v3/smtp/email", {
        method: "POST", headers: { "Content-Type": "application/json", "api-key": apiKey },
        body: JSON.stringify({
          sender: { name: "Astrotipo", email: "hola@astrotipo.com.ar" },
          to: [{ email: c.email }], replyTo: { email: "hola@astrotipo.com.ar", name: "Astrotipo" },
          subject: mail.asunto, htmlContent: mail.html, tags: ["permiso-astrotipo"],
        }),
      });
      if (r.status === 201 || r.status === 200) resumen.permisosEnviados++; else resumen.errores++;
    }
    return res.status(200).json(resumen);
  } catch (e) {
    console.error(e);
    return res.status(500).json({ error: "Error en el seguimiento" });
  }
}
