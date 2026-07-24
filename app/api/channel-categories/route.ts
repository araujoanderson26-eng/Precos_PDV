type ChannelCategoryInput = {
  id?: string;
  name?: string;
};

const defaults = [
  "Distribuidor",
  "Atacado",
  "Cash & Carry",
  "Key Account",
  "Varejo Grande",
  "Varejo Pequeno",
];

const schema = `CREATE TABLE IF NOT EXISTS channel_categories (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  sort_order INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL
)`;

async function ready() {
  const { env } = await import("cloudflare:workers");
  if (!env.DB) throw new Error("Base de categorias de canais indisponível.");
  await env.DB.prepare(schema).run();
  const count = await env.DB.prepare("SELECT COUNT(*) AS total FROM channel_categories").first<{ total: number }>();
  if (!Number(count?.total)) {
    await env.DB.batch(
      defaults.map((name, index) =>
        env.DB.prepare(
          "INSERT OR IGNORE INTO channel_categories (id, name, sort_order, updated_at) VALUES (?, ?, ?, ?)",
        ).bind(crypto.randomUUID(), name, index, new Date().toISOString()),
      ),
    );
  }
  return env.DB;
}

function clean(value: unknown) {
  return String(value ?? "").trim().replace(/\s+/g, " ");
}

export async function GET() {
  try {
    const db = await ready();
    const result = await db
      .prepare("SELECT * FROM channel_categories ORDER BY sort_order, name")
      .all();
    return Response.json({ categories: result.results });
  } catch (error) {
    return Response.json(
      { error: error instanceof Error ? error.message : "Falha ao carregar canais." },
      { status: 500 },
    );
  }
}

export async function POST(request: Request) {
  try {
    const input = (await request.json()) as ChannelCategoryInput;
    const name = clean(input.name);
    if (!name) {
      return Response.json({ error: "Informe o nome da categoria de canal." }, { status: 400 });
    }
    const db = await ready();
    const existing = await db
      .prepare("SELECT id FROM channel_categories WHERE lower(name) = lower(?) AND id <> ?")
      .bind(name, input.id ?? "")
      .first();
    if (existing) {
      return Response.json({ error: "Já existe uma categoria de canal com esse nome." }, { status: 409 });
    }
    const now = new Date().toISOString();
    if (input.id) {
      const result = await db
        .prepare("UPDATE channel_categories SET name = ?, updated_at = ? WHERE id = ?")
        .bind(name, now, input.id)
        .run();
      if (!result.meta.changes) {
        return Response.json({ error: "Categoria de canal não encontrada." }, { status: 404 });
      }
      return Response.json({ id: input.id, name });
    }
    const id = crypto.randomUUID();
    const order = await db
      .prepare("SELECT COALESCE(MAX(sort_order), -1) + 1 AS next_order FROM channel_categories")
      .first<{ next_order: number }>();
    await db
      .prepare("INSERT INTO channel_categories (id, name, sort_order, updated_at) VALUES (?, ?, ?, ?)")
      .bind(id, name, Number(order?.next_order ?? 0), now)
      .run();
    return Response.json({ id, name }, { status: 201 });
  } catch (error) {
    return Response.json(
      { error: error instanceof Error ? error.message : "Falha ao salvar canal." },
      { status: 500 },
    );
  }
}

export async function DELETE(request: Request) {
  try {
    const id = new URL(request.url).searchParams.get("id");
    if (!id) return Response.json({ error: "Canal não informado." }, { status: 400 });
    const db = await ready();
    const count = await db.prepare("SELECT COUNT(*) AS total FROM channel_categories").first<{ total: number }>();
    if (Number(count?.total) <= 1) {
      return Response.json({ error: "Mantenha ao menos uma categoria de canal." }, { status: 400 });
    }
    const result = await db.prepare("DELETE FROM channel_categories WHERE id = ?").bind(id).run();
    if (!result.meta.changes) {
      return Response.json({ error: "Categoria de canal não encontrada." }, { status: 404 });
    }
    return Response.json({ deleted: id });
  } catch (error) {
    return Response.json(
      { error: error instanceof Error ? error.message : "Falha ao excluir canal." },
      { status: 500 },
    );
  }
}
