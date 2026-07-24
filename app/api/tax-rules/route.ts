type TaxRuleInput = {
  id?: string;
  scope?: string;
  scopeValue?: string;
  ncm?: string;
  productType?: string;
  ipi?: number;
  mva?: number;
  icmsOut?: number;
  icmsIn?: number;
  fcp?: number;
  pisCofins?: number;
  extraTaxes?: { name?: string; rate?: number }[];
};

const schema = `CREATE TABLE IF NOT EXISTS tax_rules (
  id TEXT PRIMARY KEY,
  scope TEXT NOT NULL,
  scope_value TEXT NOT NULL,
  ncm TEXT NOT NULL DEFAULT '',
  product_type TEXT NOT NULL DEFAULT '',
  ipi REAL NOT NULL DEFAULT 0,
  mva REAL NOT NULL DEFAULT 0,
  icms_out REAL NOT NULL DEFAULT 0,
  icms_in REAL NOT NULL DEFAULT 0,
  fcp REAL NOT NULL DEFAULT 0,
  pis_cofins REAL NOT NULL DEFAULT 0,
  extra_taxes TEXT NOT NULL DEFAULT '[]',
  updated_at TEXT NOT NULL
)`;

async function ready() {
  const { env } = await import("cloudflare:workers");
  if (!env.DB) throw new Error("Base fiscal indisponível.");
  await env.DB.prepare(schema).run();
  const columns = await env.DB.prepare("PRAGMA table_info(tax_rules)").all();
  if (!(columns.results ?? []).some((column) => column.name === "extra_taxes")) {
    await env.DB.prepare("ALTER TABLE tax_rules ADD COLUMN extra_taxes TEXT NOT NULL DEFAULT '[]'").run();
  }
  return env.DB;
}

function norm(value: unknown) {
  return String(value ?? "").trim().toUpperCase();
}

function number(value: unknown) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function makeId(rule: TaxRuleInput) {
  return [
    norm(rule.scope),
    norm(rule.scopeValue),
    norm(rule.ncm).replace(/\D/g, ""),
    norm(rule.productType),
  ]
    .join("|")
    .replace(/[^A-Z0-9|_-]/g, "");
}

export async function GET() {
  try {
    const db = await ready();
    const result = await db
      .prepare("SELECT * FROM tax_rules ORDER BY scope, scope_value, product_type, ncm")
      .all();
    return Response.json({ rules: result.results });
  } catch (error) {
    return Response.json(
      { error: error instanceof Error ? error.message : "Falha ao carregar impostos." },
      { status: 500 },
    );
  }
}

export async function POST(request: Request) {
  try {
    const payload = (await request.json()) as { rules?: TaxRuleInput[] };
    const rules = Array.isArray(payload.rules) ? payload.rules.slice(0, 1000) : [];
    if (!rules.length) {
      return Response.json({ error: "Nenhuma regra válida recebida." }, { status: 400 });
    }
    const db = await ready();
    const now = new Date().toISOString();
    const statements = rules.map((rule) => {
      const scope = norm(rule.scope) === "REGIONAL" ? "REGIONAL" : "UF";
      const scopeValue = norm(rule.scopeValue);
      const ncm = norm(rule.ncm).replace(/\D/g, "");
      const productType = norm(rule.productType);
      if (!scopeValue || (!ncm && !productType)) {
        throw new Error("Informe regional/UF e também NCM ou tipo de produto.");
      }
      const clean = { ...rule, scope, scopeValue, ncm, productType };
      return db
        .prepare(
          `INSERT INTO tax_rules
            (id, scope, scope_value, ncm, product_type, ipi, mva, icms_out, icms_in, fcp, pis_cofins, extra_taxes, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET
            ipi=excluded.ipi, mva=excluded.mva, icms_out=excluded.icms_out,
            icms_in=excluded.icms_in, fcp=excluded.fcp,
            pis_cofins=excluded.pis_cofins, extra_taxes=excluded.extra_taxes,
            updated_at=excluded.updated_at`,
        )
        .bind(
          rule.id || makeId(clean),
          scope,
          scopeValue,
          ncm,
          productType,
          number(rule.ipi),
          number(rule.mva),
          number(rule.icmsOut),
          number(rule.icmsIn),
          number(rule.fcp),
          number(rule.pisCofins),
          JSON.stringify(
            (Array.isArray(rule.extraTaxes) ? rule.extraTaxes : [])
              .map((item) => ({ name: norm(item.name), rate: number(item.rate) }))
              .filter((item) => item.name),
          ),
          now,
        );
    });
    await db.batch(statements);
    return Response.json({ saved: statements.length }, { status: 201 });
  } catch (error) {
    return Response.json(
      { error: error instanceof Error ? error.message : "Falha ao salvar impostos." },
      { status: 500 },
    );
  }
}

export async function DELETE(request: Request) {
  try {
    const id = new URL(request.url).searchParams.get("id");
    if (!id) return Response.json({ error: "ID não informado." }, { status: 400 });
    const db = await ready();
    await db.prepare("DELETE FROM tax_rules WHERE id = ?").bind(id).run();
    return Response.json({ deleted: id });
  } catch (error) {
    return Response.json(
      { error: error instanceof Error ? error.message : "Falha ao excluir regra." },
      { status: 500 },
    );
  }
}
