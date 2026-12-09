// Wachtwoord-beveiligd: vanuit Beheer Samenkomsten (Mac-app) een avond aanpassen die uit Op doortocht komt.
// - { actie: "thema", eventId: "dt-...", thema }  zet het thema in Op doortocht (kaart én samenkomsten).
// - { actie: "annuleer", eventId: "dt-..." }      haalt de avond van de kaart en uit de samenkomsten
//   (zichtbaar: false) en mailt iedereen die bevestigd is of op de wachtlijst staat.
// Geen build nodig: Op doortocht staat in Blobs. De aanmeldlijsten blijven bewaard.

import { getStore } from "@netlify/blobs";
import { wachtwoordKlopt } from "./lib/wachtwoord.mjs";
import { gegevensStore, GEGEVENS_SLEUTEL, START, controleer, json, zetOm } from "./lib/doortocht.mjs";
import { alleSamenkomsten, UIT_DOORTOCHT } from "./lib/samenkomsten-lijst.mjs";
import { isProductie, storeNaam } from "./lib/omgeving.mjs";
import { AFZENDER, ANTWOORD_ADRES } from "./lib/mail.mjs";
import { annuleerMail } from "./lib/mails.mjs";

async function mailAnnulering({ persoon, event, prefix }) {
  const RESEND_API_KEY = Netlify.env.get("RESEND_API_KEY");
  if (!RESEND_API_KEY) return "geen RESEND_API_KEY";
  const mail = annuleerMail({ naam: persoon.name, eten: !!persoon.eten, event, lang: persoon.lang || "nl" });
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${RESEND_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from: AFZENDER,
      to: [persoon.email],
      reply_to: ANTWOORD_ADRES,
      subject: prefix + mail.onderwerp,
      html: mail.html,
      text: mail.text,
    }),
  });
  if (!res.ok) {
    console.error("Resend API error (annulering):", await res.text());
    return `fout ${res.status}`;
  }
  return "verstuurd";
}

export default async (req, context) => {
  if (req.method !== "POST") return json({ ok: false, error: "Method not allowed" }, 405);

  try {
    const { password, actie, eventId, thema } = await req.json();
    const EDITOR_PASSWORD = Netlify.env.get("EDITOR_PASSWORD");
    if (!EDITOR_PASSWORD) return json({ ok: false, error: "Beheerscherm is nog niet geconfigureerd (EDITOR_PASSWORD ontbreekt)." }, 500);
    if (!wachtwoordKlopt(password, EDITOR_PASSWORD)) return json({ ok: false, error: "Onjuist wachtwoord." }, 401);

    if (typeof eventId !== "string" || !eventId.startsWith(UIT_DOORTOCHT) || !["thema", "annuleer"].includes(actie)) {
      return json({ ok: false, error: "Ongeldige aanvraag." }, 400);
    }

    const dtStore = getStore(gegevensStore(context));
    const gegevens = zetOm(await dtStore.get(GEGEVENS_SLEUTEL, { type: "json" })) || START;
    const bijeenkomst = gegevens.bijeenkomsten.find((b) => UIT_DOORTOCHT + b.id === eventId);
    if (!bijeenkomst) return json({ ok: false, error: "Deze avond staat niet (meer) in Op doortocht." }, 404);

    if (actie === "thema") {
      bijeenkomst.thema = String(thema || "").trim().slice(0, 120);
      const { fout, gegevens: schoon } = controleer(gegevens);
      if (fout) return json({ ok: false, error: fout }, 400);
      await dtStore.setJSON(GEGEVENS_SLEUTEL, schoon);
      return json({ ok: true, thema: bijeenkomst.thema });
    }

    // Annuleren: eerst de gegevens van de avond vastleggen voor de mail, dan verbergen, dan mailen.
    const event = (await alleSamenkomsten(context)).find((e) => e.id === eventId);
    if (!event) return json({ ok: false, error: "Deze avond staat niet (meer) bij de samenkomsten." }, 404);

    bijeenkomst.zichtbaar = false;
    const { fout, gegevens: schoon } = controleer(gegevens);
    if (fout) return json({ ok: false, error: fout }, 400);
    await dtStore.setJSON(GEGEVENS_SLEUTEL, schoon);

    const store = getStore(storeNaam(context));
    const [confirmed, wachtlijst] = await Promise.all([
      store.get(`${eventId}::confirmed`, { type: "json" }).then((v) => (Array.isArray(v) ? v : [])),
      store.get(`${eventId}::wachtlijst`, { type: "json" }).then((v) => (Array.isArray(v) ? v : [])),
    ]);
    const prefix = isProductie(context) ? "" : "[TEST] ";
    const gezien = new Set();
    const mensen = [...confirmed, ...wachtlijst].filter((p) => p?.email && !gezien.has(p.email) && gezien.add(p.email));

    const fouten = [];
    let verstuurd = 0;
    for (const persoon of mensen) {
      const uitkomst = await mailAnnulering({ persoon, event, prefix }).catch((e) => `fout ${e.message}`);
      if (uitkomst === "verstuurd") verstuurd++;
      else fouten.push(`${persoon.name || persoon.email}: ${uitkomst}`);
    }
    await store.setJSON(`${eventId}::geannuleerd`, { op: new Date().toISOString(), verstuurd, fouten });

    return json({ ok: true, verstuurd, totaal: mensen.length, fouten });
  } catch (error) {
    console.error("Error in doortocht-samenkomst:", error);
    return json({ ok: false, error: "Interne fout." }, 500);
  }
};
