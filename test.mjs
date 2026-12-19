// Teste automático do fluxo completo, sem precisar clicar em nada:
// sobe o servidor numa porta de teste, com um banco temporário, e confere
// cadastrar -> contratar -> confirmar -> concluir -> avaliar, além das
// regras que devem dar erro (avaliar antes de concluir, excluir prestador
// com histórico, pular status...).
//
// Como rodar: node test.mjs   (ou: npm test)

import { spawn } from "node:child_process";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import assert from "node:assert/strict";

const PORT = 3107;
const BASE = `http://localhost:${PORT}`;
const dataDir = await mkdtemp(path.join(tmpdir(), "marketplace-test-"));

const server = spawn(process.execPath, ["server.js"], {
  env: { ...process.env, PORT: String(PORT), DATA_DIR: dataDir },
  stdio: "ignore",
});

async function api(pathname, options = {}) {
  const res = await fetch(BASE + pathname, {
    headers: { "Content-Type": "application/json" },
    ...options,
    body: options.body ? JSON.stringify(options.body) : undefined,
  });
  return { status: res.status, data: await res.json().catch(() => ({})) };
}

try {
  // Espera o servidor subir.
  for (let i = 0; i < 50; i++) {
    try { await fetch(BASE + "/api/marketplace"); break; }
    catch { await new Promise((r) => setTimeout(r, 100)); }
  }

  // 1. Começa vazio e a tela é entregue.
  let r = await api("/api/marketplace");
  assert.deepEqual(r.data, { providers: [], bookings: [] });
  const home = await fetch(BASE + "/");
  assert.equal(home.status, 200);
  assert.match(await home.text(), /Marketplace de Serviços/);

  // 2. Cadastra prestadora (R$ 80/hora) e confere validação de preço.
  r = await api("/api/providers", { method: "POST", body: {
    name: "Teste Prestadora", category: "Limpeza", specialty: "Faxina",
    priceCents: 0, priceUnit: "hora", city: "São Paulo",
  }});
  assert.equal(r.status, 400);

  r = await api("/api/providers", { method: "POST", body: {
    name: "Teste Prestadora", category: "Limpeza", specialty: "Faxina residencial",
    description: "", priceCents: 8000, priceUnit: "hora",
    city: "São Paulo", neighborhood: "Centro", state: "sp", phone: "", available: true,
  }});
  assert.equal(r.status, 201);
  const providerId = r.data.id;

  // 3. Contrata 3 horas: total = 80 x 3 = R$ 240 (24000 centavos).
  r = await api("/api/bookings", { method: "POST", body: {
    providerId, clientName: "Cliente Teste", serviceDate: "2027-01-10",
    serviceTime: "09:00", quantity: 3,
  }});
  assert.equal(r.status, 201);
  assert.equal(r.data.totalCents, 24000);
  const bookingId = r.data.id;

  // 4. Não pode avaliar antes de concluir, nem pular de pendente p/ concluída.
  r = await api(`/api/bookings/${bookingId}/review`, { method: "POST", body: { rating: 5 } });
  assert.equal(r.status, 400);
  r = await api(`/api/bookings/${bookingId}/status`, { method: "PATCH", body: { status: "concluida" } });
  assert.equal(r.status, 400);

  // 5. Fluxo certo: confirmar -> concluir -> avaliar (uma vez só).
  for (const status of ["confirmada", "concluida"]) {
    r = await api(`/api/bookings/${bookingId}/status`, { method: "PATCH", body: { status } });
    assert.equal(r.status, 200, status);
  }
  r = await api(`/api/bookings/${bookingId}/review`, {
    method: "POST", body: { rating: 5, comment: "Ótimo!" },
  });
  assert.equal(r.status, 201);
  r = await api(`/api/bookings/${bookingId}/review`, { method: "POST", body: { rating: 4 } });
  assert.equal(r.status, 400);

  // 6. Nota média e serviços concluídos aparecem na lista.
  r = await api("/api/marketplace");
  assert.equal(r.data.providers[0].ratingAvg, 5);
  assert.equal(r.data.providers[0].jobsDone, 1);
  assert.equal(r.data.providers[0].state, "SP");
  assert.equal(r.data.bookings[0].status, "concluida");
  assert.equal(r.data.bookings[0].reviewRating, 5);

  // 7. Prestador com histórico não pode ser excluído; indisponível não contrata.
  r = await api(`/api/providers/${providerId}`, { method: "DELETE" });
  assert.equal(r.status, 400);
  r = await api(`/api/providers/${providerId}`, { method: "PUT", body: {
    name: "Teste Prestadora", category: "Limpeza", specialty: "Faxina residencial",
    priceCents: 9000, priceUnit: "hora", city: "São Paulo", available: false,
  }});
  assert.equal(r.status, 200);
  r = await api("/api/bookings", { method: "POST", body: {
    providerId, clientName: "Cliente Teste", serviceDate: "2027-01-11", quantity: 1,
  }});
  assert.equal(r.status, 400);

  // 8. Ninguém lê arquivo fora da pasta public/.
  const traversal = await fetch(BASE + "/../server.js");
  assert.notEqual(traversal.status, 200);

  console.log("✅ Todos os testes passaram: cadastro, contratação com total,");
  console.log("   status, avaliação e regras de erro funcionando.");
} finally {
  server.kill();
}
