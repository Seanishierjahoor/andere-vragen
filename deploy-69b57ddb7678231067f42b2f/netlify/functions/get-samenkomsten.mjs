// Levert de lijst van komende samenkomsten met status "open", "vol" of "afgelast" —
// nooit een aantal plekken, zodat de widget die informatie niet kan tonen.

import { getStore } from "@netlify/blobs";
import { storeNaam } from "./lib/omgeving.mjs";
import { alleSamenkomsten } from "./lib/samenkomsten-lijst.mjs";

export default async (req, context) => {
  try {
    const store = getStore(storeNaam(context));
    const nu = Date.now();

    const samenkomsten = await alleSamenkomsten(context);
    const events = await Promise.all(
      samenkomsten
        .filter((event) => new Date(event.start).getTime() > nu)
        .map(async (event) => {
          const raw = await store.get(`${event.id}::confirmed`, { type: "json" });
          const confirmed = Array.isArray(raw) ? raw : [];
          const confirmedCount = confirmed.length;
          return {
            id: event.id,
            start: event.start,
            duurMinuten: event.duurMinuten,
            locatie: event.locatie,
            adres: event.adres || "",
            thema: (event.thema || "").trim(),
            status: event.afgelast ? "afgelast" : confirmedCount >= event.capaciteit ? "vol" : "open",
          };
        })
    );

    events.sort((a, b) => new Date(a.start) - new Date(b.start));

    return new Response(JSON.stringify(events), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  } catch (error) {
    console.error("Error in get-samenkomsten:", error);
    return new Response(JSON.stringify([]), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  }
};
