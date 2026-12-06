import { loadConfig } from "@radar/shared";
import { z } from "zod";
import { criarClienteDb } from "./index.js";
import { semear } from "./seed.js";

const { DATABASE_URL } = loadConfig(z.object({ DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }) }));

const db = criarClienteDb(DATABASE_URL);
try {
  await semear(db);
  console.log("Seed aplicado: 3 editais fictícios.");
} finally {
  await db.$disconnect();
}
