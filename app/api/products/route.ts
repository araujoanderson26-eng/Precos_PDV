type ProductInput = {
  code?: string;
  description?: string;
  unitsPerBox?: number;
  classification?: string;
  fiscalCategory?: string;
  ncm?: string;
};

const schema = `CREATE TABLE IF NOT EXISTS products (
  code TEXT PRIMARY KEY,
  description TEXT NOT NULL,
  units_per_box INTEGER NOT NULL DEFAULT 1,
  classification TEXT NOT NULL DEFAULT '',
  fiscal_category TEXT NOT NULL,
  ncm TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL
)`;

async function ready() {
  const { env } = await import("cloudflare:workers");
  if (!env.DB) throw new Error("Base de produtos indisponível.");
  await env.DB.prepare(schema).run();
  return env.DB;
}

function norm(value: unknown) {
  return String(value ?? "").trim();
}

export async function GET() {
  try {
    const db = await ready();
    const result = await db.prepare("SELECT * FROM products ORDER BY description").all();
    return Response.json({ products: result.results });
  } catch (error) {
    return Response.json(
      { error: error instanceof Error ? error.message : "Falha ao carregar produtos." },
      { status: 500 },
    );
  }
}

export async function POST(request: Request) {
  try {
    const product = (await request.json()) as ProductInput;
    const code = norm(product.code);
    const description = norm(product.description);
    const fiscalCategory = norm(product.fiscalCategory).toUpperCase();
    if (!code || !description || !fiscalCategory) {
      return Response.json(
        { error: "Código, descrição e tipo de produto são obrigatórios." },
        { status: 400 },
      );
    }
    const db = await ready();
    await db
      .prepare(
        `INSERT INTO products
          (code, description, units_per_box, classification, fiscal_category, ncm, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(code) DO UPDATE SET
          description=excluded.description, units_per_box=excluded.units_per_box,
          classification=excluded.classification, fiscal_category=excluded.fiscal_category,
          ncm=excluded.ncm, updated_at=excluded.updated_at`,
      )
      .bind(
        code,
        description,
        Math.max(1, Number(product.unitsPerBox) || 1),
        norm(product.classification).toUpperCase(),
        fiscalCategory,
        norm(product.ncm).replace(/\D/g, ""),
        new Date().toISOString(),
      )
      .run();
    return Response.json({ saved: code }, { status: 201 });
  } catch (error) {
    return Response.json(
      { error: error instanceof Error ? error.message : "Falha ao salvar produto." },
      { status: 500 },
    );
  }
}

export async function DELETE(request: Request) {
  try {
    const code = new URL(request.url).searchParams.get("code");
    if (!code) return Response.json({ error: "Código não informado." }, { status: 400 });
    const db = await ready();
    await db.prepare("DELETE FROM products WHERE code = ?").bind(code).run();
    return Response.json({ deleted: code });
  } catch (error) {
    return Response.json(
      { error: error instanceof Error ? error.message : "Falha ao excluir produto." },
      { status: 500 },
    );
  }
}
