// Alle samenkomsten waarvoor je je kunt aanmelden: de lijst uit Beheer Samenkomsten (data/samenkomsten.mjs)
// plus de bijeenkomsten uit Op doortocht die onder "Komt eraan" staan (tot en met de datumgrens toonTot)
// en het vinkje "Aanmelden via samenkomsten" hebben. Zo hoeft een datum maar op één plek ingevuld te worden,
// en kost een nieuwe datum geen build (Op doortocht staat in Blobs).
//
// - Samenkomsten uit Op doortocht krijgen id "dt-<id van de bijeenkomst>"; aan die id hangen de aanmeldingen.
// - Altijd gesprek om 19:00, twee uur, 15 plekken (mee-eten om 18:00 regelt de aanmelding zelf).
// - Staat een datum al in Beheer Samenkomsten, dan telt die en komt hij er niet dubbel in.
// - Pas vanaf de dag van de koppeling (VANAF), zodat oude Op doortocht-avonden niet opduiken.

import { getStore } from "@netlify/blobs";
import bestand from "../data/samenkomsten.mjs";
import { gegevensStore, GEGEVENS_SLEUTEL, START, zetOm } from "./doortocht.mjs";

export const UIT_DOORTOCHT = "dt-";
const VANAF = "2026-12-08";
const TZ = "Europe/Amsterdam";

export const komtUitDoortocht = (event) => typeof event?.id === "string" && event.id.startsWith(UIT_DOORTOCHT);

// Moet een bijeenkomst bij de samenkomsten? Zonder keuze in het beheer: alleen een Filosofisch gesprek.
export const aanmeldenStandaard = (soort) => /filosofisch gesprek/i.test(soort || "");

// "2027-01-07" -> "2027-01-07T19:00:00+01:00", met de juiste zomer- of wintertijd.
function startOm19(datum) {
  const middag = new Date(`${datum}T12:00:00Z`);
  const naam = new Intl.DateTimeFormat("en-US", { timeZone: TZ, timeZoneName: "shortOffset" })
    .formatToParts(middag).find((p) => p.type === "timeZoneName")?.value || "GMT+1";
  const uren = Number((naam.match(/GMT([+-]\d+)/) || [])[1] || 1);
  const teken = uren < 0 ? "-" : "+";
  return `${datum}T19:00:00${teken}${String(Math.abs(uren)).padStart(2, "0")}:00`;
}

export async function samenkomstenUitDoortocht(context) {
  try {
    const opgeslagen = await getStore(gegevensStore(context)).get(GEGEVENS_SLEUTEL, { type: "json" });
    const g = zetOm(opgeslagen) || START;
    const grens = /^\d{4}-\d{2}-\d{2}$/.test(g.toonTot || "") ? g.toonTot : "9999-12-31";
    const alInBestand = new Set(bestand.map((e) => new Date(e.start).toLocaleDateString("sv-SE", { timeZone: TZ })));
    const plekVan = (b) => g.plekken.find((p) => p.id === (b.plek || b.plekken?.[0]));
    return g.bijeenkomsten
      .filter((b) => b.zichtbaar !== false && b.datum >= VANAF && b.datum <= grens && !alInBestand.has(b.datum))
      .filter((b) => (typeof b.aanmelden === "boolean" ? b.aanmelden : aanmeldenStandaard(b.soort)))
      .map((b) => {
        const plek = plekVan(b);
        return {
          id: UIT_DOORTOCHT + b.id,
          start: startOm19(b.datum),
          duurMinuten: 120,
          locatie: plek?.naam || "Plek volgt",
          adres: plek?.adres || "",
          thema: (b.thema || "").trim(),
          capaciteit: 15,
          bron: "doortocht",
        };
      });
  } catch (error) {
    console.error("Op doortocht kon niet gelezen worden voor de samenkomsten:", error);
    return [];
  }
}

// Bestand + Op doortocht, op datum gesorteerd.
export async function alleSamenkomsten(context) {
  const extra = await samenkomstenUitDoortocht(context);
  return [...bestand, ...extra].sort((a, b) => new Date(a.start) - new Date(b.start));
}
