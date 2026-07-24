"use client";

import {
  ArrowLeftRight,
  BadgePercent,
  BarChart3,
  Calculator,
  Check,
  CheckCircle2,
  ChevronRight,
  Database,
  Download,
  FileSpreadsheet,
  PackagePlus,
  Plus,
  RefreshCw,
  Search,
  Settings2,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import data from "./default-data.json";

type Product = {
  codigo: string;
  descricao: string;
  cxEmb: number;
  classificacao: string;
  categoriaFiscal: string;
  ncm?: string;
};

type Tax = {
  ipi: number;
  mva: number;
  icmsSai: number;
  icmsEnt: number;
  fcp: number;
  pisCofins: number;
  extraTaxes: ExtraTax[];
};

type ExtraTax = { name: string; rate: number };

type TaxRule = {
  id: string;
  scope: "UF" | "REGIONAL";
  scopeValue: string;
  ncm: string;
  productType: string;
  ipi: number;
  mva: number;
  icmsOut: number;
  icmsIn: number;
  fcp: number;
  pisCofins: number;
  extraTaxes: ExtraTax[];
  updatedAt?: string;
};

type MarginType = "margin" | "markup";
type StMode = "auto" | "st" | "no_st";
type IcmsCreditMode = "auto" | "yes" | "no";
type Channel = {
  name: string;
  active: boolean;
  cost: number;
  rate: number;
  rateType: MarginType;
  expenses: number;
  retailRate: number;
  retailRateType: MarginType;
  retailIcmsIn: number;
  retailIcmsOut: number;
  completeChain: boolean;
  direction: "forward" | "reverse";
  targetPrice: number;
};
type ChannelCategory = { id: string; name: string; sortOrder?: number };

type CalcResult = {
  purchase: number;
  grossCost: number;
  netCost: number;
  price: number;
  ipiValue: number;
  stValue: number;
  credits: number;
  outputTaxes: number;
  marginValue: number;
  icmsCredit: number;
  pisCredit: number;
  mvaBase: number;
  hasSt: boolean;
  outputRate: number;
};

const DEFAULT_PRODUCTS = data.products as Record<string, Product>;
const DEFAULT_TAXES = data.taxes as Record<string, Record<string, Tax>>;
const REGIONS = data.regions as Record<string, string[]>;
const UFS = Object.keys(DEFAULT_TAXES).sort();
const TYPES = Array.from(
  new Set(Object.values(DEFAULT_PRODUCTS).map((p) => p.categoriaFiscal)),
).sort();
const DEFAULT_CHANNEL_OPTIONS = [
  "Distribuidor",
  "Atacado",
  "Cash & Carry",
  "Key Account",
  "Varejo Grande",
  "Varejo Pequeno",
];
function newChannel(name: string, active = false): Channel {
  return {
    name,
    active,
    cost: 0,
    rate: 0,
    rateType: "margin",
    expenses: 0,
    retailRate: 0,
    retailRateType: "margin",
    retailIcmsIn: 0,
    retailIcmsOut: 0,
    completeChain: name === "Distribuidor",
    direction: "forward",
    targetPrice: 0,
  };
}
const EMPTY_TAX: Tax = {
  ipi: 0,
  mva: 0,
  icmsSai: 0,
  icmsEnt: 0,
  fcp: 0,
  pisCofins: 0,
  extraTaxes: [],
};

function money(value: number) {
  return Number.isFinite(value)
    ? value.toLocaleString("pt-BR", { style: "currency", currency: "BRL" })
    : "—";
}

function pct(value: number, digits = 2) {
  return `${(value * 100).toLocaleString("pt-BR", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  })}%`;
}

function normalize(value: unknown) {
  return String(value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toUpperCase();
}

function parseRate(value: unknown) {
  if (typeof value === "number") return value > 1 ? value / 100 : value;
  const parsed = Number(
    String(value ?? "")
      .replace("%", "")
      .replace(/\./g, "")
      .replace(",", "."),
  );
  if (!Number.isFinite(parsed)) return 0;
  return parsed > 1 ? parsed / 100 : parsed;
}

function calculateForward(
  purchase: number,
  rate: number,
  expenses: number,
  tax: Tax,
  options: {
    rateType: MarginType;
    creditIcms: boolean;
    creditPis: boolean;
    stMode: StMode;
  },
): CalcResult {
  const ipiValue = purchase * tax.ipi;
  const baseWithIpi = purchase + ipiValue;
  const hasSt =
    options.stMode === "st" ||
    (options.stMode === "auto" && tax.mva > 0.000001);
  const mvaBase = hasSt ? baseWithIpi * (1 + tax.mva) : 0;
  const stValue = hasSt
    ? Math.max(0, mvaBase * tax.icmsSai - purchase * tax.icmsEnt) +
      mvaBase * tax.fcp
    : 0;
  const icmsCredit = options.creditIcms ? purchase * tax.icmsEnt : 0;
  const pisCredit = options.creditPis ? purchase * tax.pisCofins : 0;
  const credits = icmsCredit + pisCredit;
  const grossCost = purchase + ipiValue + stValue;
  const netCost = Math.max(0, grossCost - credits);
  const extraTaxRate = tax.extraTaxes.reduce((total, item) => total + item.rate, 0);
  const outputRate =
    tax.pisCofins + extraTaxRate + expenses + (hasSt ? 0 : tax.icmsSai + tax.fcp);
  const denominator =
    options.rateType === "margin" ? 1 - rate - outputRate : 1 - outputRate;
  const price =
    denominator > 0
      ? options.rateType === "margin"
        ? netCost / denominator
        : (netCost * (1 + rate)) / denominator
      : Number.NaN;
  return {
    purchase,
    grossCost,
    netCost,
    price,
    ipiValue,
    stValue,
    credits,
    outputTaxes: Number.isFinite(price) ? price * outputRate : 0,
    marginValue:
      Number.isFinite(price)
        ? options.rateType === "margin"
          ? price * rate
          : netCost * rate
        : 0,
    icmsCredit,
    pisCredit,
    mvaBase,
    hasSt,
    outputRate,
  };
}

function reversePrice(
  target: number,
  rate: number,
  expenses: number,
  tax: Tax,
  options: Parameters<typeof calculateForward>[4],
) {
  let low = 0;
  let high = Math.max(target * 2, 1);
  for (let index = 0; index < 70; index += 1) {
    if (calculateForward(high, rate, expenses, tax, options).price >= target) break;
    high *= 2;
  }
  for (let index = 0; index < 80; index += 1) {
    const middle = (low + high) / 2;
    if (calculateForward(middle, rate, expenses, tax, options).price > target) high = middle;
    else low = middle;
  }
  return (low + high) / 2;
}

function regionForUf(uf: string) {
  return Object.entries(REGIONS).find(([, states]) => states.includes(uf))?.[0] ?? "";
}

function ruleTax(rule: TaxRule): Tax {
  return {
    ipi: rule.ipi,
    mva: rule.mva,
    icmsSai: rule.icmsOut,
    icmsEnt: rule.icmsIn,
    fcp: rule.fcp,
    pisCofins: rule.pisCofins,
    extraTaxes: rule.extraTaxes,
  };
}

function resolveRule(
  rules: TaxRule[],
  uf: string,
  ncm: string,
  productType: string,
) {
  const region = normalize(regionForUf(uf));
  const cleanNcm = ncm.replace(/\D/g, "");
  const type = normalize(productType);
  const scored = rules
    .map((rule) => {
      const scopeMatch =
        (rule.scope === "UF" && normalize(rule.scopeValue) === uf) ||
        (rule.scope === "REGIONAL" && normalize(rule.scopeValue) === region);
      if (!scopeMatch) return { rule, score: -1 };
      const ruleNcm = rule.ncm.replace(/\D/g, "");
      const ncmMatch = ruleNcm && cleanNcm.startsWith(ruleNcm);
      const typeMatch = rule.productType && normalize(rule.productType) === type;
      if (ruleNcm && !ncmMatch) return { rule, score: -1 };
      if (rule.productType && !typeMatch) return { rule, score: -1 };
      let score = rule.scope === "UF" ? 40 : 20;
      if (ncmMatch) score += 100 + ruleNcm.length;
      if (typeMatch) score += 50;
      return { rule, score };
    })
    .filter((item) => item.score >= 0)
    .sort((a, b) => b.score - a.score);
  return scored[0]?.rule;
}

function fieldValue(row: Record<string, unknown>, aliases: string[]) {
  const entry = Object.entries(row).find(([key]) =>
    aliases.some((alias) => normalize(key).includes(normalize(alias))),
  );
  return entry?.[1];
}

export default function PricingApp() {
  const firstProduct = DEFAULT_PRODUCTS["8016"] ?? Object.values(DEFAULT_PRODUCTS)[0];
  const [view, setView] = useState<"simulator" | "channels">("simulator");
  const [customProducts, setCustomProducts] = useState<Record<string, Product>>({});
  const products = { ...DEFAULT_PRODUCTS, ...customProducts };
  const [code, setCode] = useState(firstProduct.codigo);
  const [uf, setUf] = useState("SP");
  const [ncm, setNcm] = useState(firstProduct.ncm ?? "");
  const [productType, setProductType] = useState(firstProduct.categoriaFiscal);
  const [mode, setMode] = useState<"forward" | "reverse">("forward");
  const [baseValue, setBaseValue] = useState(10);
  const [targetValue, setTargetValue] = useState(20);
  const [margin, setMargin] = useState(0.3);
  const [marginType, setMarginType] = useState<MarginType>("margin");
  const [expenses, setExpenses] = useState(0);
  const [icmsCreditMode, setIcmsCreditMode] = useState<IcmsCreditMode>("auto");
  const [creditPis, setCreditPis] = useState(true);
  const [stMode, setStMode] = useState<StMode>("auto");
  const [taxOverrides, setTaxOverrides] = useState<Partial<Tax>>({});
  const [rules, setRules] = useState<TaxRule[]>([]);
  const [taxCenterOpen, setTaxCenterOpen] = useState(false);
  const [productCenterOpen, setProductCenterOpen] = useState(false);
  const [channelCenterOpen, setChannelCenterOpen] = useState(false);
  const [channelCategories, setChannelCategories] = useState<ChannelCategory[]>(
    DEFAULT_CHANNEL_OPTIONS.map((name, index) => ({ id: `default-${index}`, name })),
  );
  const [activeTaxTab, setActiveTaxTab] = useState<"import" | "manual" | "rules">(
    "import",
  );
  const [importRows, setImportRows] = useState<TaxRule[]>([]);
  const [notice, setNotice] = useState("");
  const [saving, setSaving] = useState(false);
  const [channels, setChannels] = useState<Channel[]>([
    { name: "Distribuidor", active: true, cost: 10, rate: .15, rateType: "margin", expenses: 0, retailRate: .28, retailRateType: "margin", retailIcmsIn: .12, retailIcmsOut: .18, completeChain: true, direction: "forward", targetPrice: 24 },
    { name: "Atacado", active: true, cost: 10, rate: .14, rateType: "margin", expenses: 0, retailRate: .25, retailRateType: "margin", retailIcmsIn: .12, retailIcmsOut: .18, completeChain: false, direction: "forward", targetPrice: 18 },
    { name: "Cash & Carry", active: true, cost: 10, rate: .20, rateType: "margin", expenses: 0, retailRate: .25, retailRateType: "margin", retailIcmsIn: .12, retailIcmsOut: .18, completeChain: false, direction: "forward", targetPrice: 19 },
    { name: "Key Account", active: false, cost: 10, rate: .22, rateType: "margin", expenses: 0, retailRate: .25, retailRateType: "margin", retailIcmsIn: .12, retailIcmsOut: .18, completeChain: false, direction: "forward", targetPrice: 20 },
    { name: "Varejo Grande", active: false, cost: 10, rate: .27, rateType: "margin", expenses: 0, retailRate: .25, retailRateType: "margin", retailIcmsIn: .12, retailIcmsOut: .18, completeChain: false, direction: "forward", targetPrice: 21 },
    { name: "Varejo Pequeno", active: false, cost: 10, rate: .32, rateType: "margin", expenses: 0, retailRate: .25, retailRateType: "margin", retailIcmsIn: .12, retailIcmsOut: .18, completeChain: false, direction: "forward", targetPrice: 23 },
  ]);
  const fileRef = useRef<HTMLInputElement>(null);
  const product = products[code] ?? firstProduct;
  const availableProductTypes = Array.from(
    new Set([...TYPES, ...rules.map((rule) => rule.productType).filter(Boolean)]),
  ).sort();

  useEffect(() => {
    Promise.all([
      fetch("/api/tax-rules").then((response) => response.json()),
      fetch("/api/products").then((response) => response.json()),
      fetch("/api/channel-categories").then((response) => response.json()),
    ])
      .then(([taxResult, productResult, channelResult]) => {
        setRules((taxResult.rules ?? []).map(mapDbRule));
        setCustomProducts(
          Object.fromEntries(
            (productResult.products ?? []).map((row: Record<string, unknown>) => {
              const mapped = mapDbProduct(row);
              return [mapped.codigo, mapped];
            }),
          ),
        );
        const loaded = (channelResult.categories ?? []).map((row: Record<string, unknown>) => ({
          id: String(row.id),
          name: String(row.name),
          sortOrder: Number(row.sort_order ?? row.sortOrder ?? 0),
        }));
        if (loaded.length) {
          setChannelCategories(loaded);
          setChannels((current) =>
            loaded.map((category: ChannelCategory, index: number) => {
              const match = current.find((channel) => channel.name === category.name);
              return match ?? newChannel(category.name, index < 3);
            }),
          );
        }
      })
      .catch(() => setNotice("As bases personalizadas serão carregadas após a publicação."));
  }, []);

  const customRule = resolveRule(rules, uf, ncm, productType);
  const fallbackTax =
    DEFAULT_TAXES[uf]?.[productType] ??
    DEFAULT_TAXES[uf]?.[normalize(productType)] ??
    EMPTY_TAX;
  const suggestedTax: Tax = {
    ...(customRule ? ruleTax(customRule) : fallbackTax),
    extraTaxes: customRule?.extraTaxes ?? [],
  };
  const tax: Tax = { ...suggestedTax, ...taxOverrides };
  const ruleLabel = customRule
    ? `${customRule.scope === "UF" ? customRule.scopeValue : `Regional ${customRule.scopeValue}`} · ${
        customRule.ncm ? `NCM ${customRule.ncm}` : customRule.productType
      }`
    : `Base original · ${uf} · ${productType}`;

  const willHaveSt =
    stMode === "st" || (stMode === "auto" && tax.mva > 0.000001);
  const effectiveCreditIcms =
    icmsCreditMode === "yes" ||
    (icmsCreditMode === "auto" && !willHaveSt);
  const calcOptions = {
    rateType: marginType,
    creditIcms: effectiveCreditIcms,
    creditPis,
    stMode,
  };
  const purchase =
    mode === "forward"
      ? baseValue
      : reversePrice(targetValue, margin, expenses, tax, calcOptions);
  const result = calculateForward(purchase, margin, expenses, tax, calcOptions);

  const channelResults = channels.map((channel) => {
    const channelOptions = { ...calcOptions, rateType: channel.rateType };
    const channelTax: Tax =
      channel.name === "Distribuidor"
        ? tax
        : {
            ...tax,
            icmsEnt: channel.retailIcmsIn,
            icmsSai: channel.retailIcmsOut,
          };
    const retailOptions = {
      ...calcOptions,
      rateType: channel.retailRateType,
      creditIcms: true,
      stMode: "no_st" as StMode,
    };
    const retailTax: Tax = {
      ...tax,
      ipi: 0,
      mva: 0,
      fcp: 0,
      icmsEnt: channel.retailIcmsIn,
      icmsSai: channel.retailIcmsOut,
    };
    let calculatedCost = channel.cost;
    if (channel.direction === "reverse") {
      if (channel.name === "Distribuidor") {
        const retailerEntry = reversePrice(
          channel.targetPrice,
          channel.retailRate,
          0,
          retailTax,
          retailOptions,
        );
        calculatedCost = reversePrice(
          retailerEntry,
          channel.rate,
          channel.expenses,
          tax,
          channelOptions,
        );
      } else {
        calculatedCost = reversePrice(
          channel.targetPrice,
          channel.rate,
          channel.expenses,
          channelTax,
          channelOptions,
        );
      }
    }
    const firstStage = calculateForward(
      calculatedCost,
      channel.rate,
      channel.expenses,
      channelTax,
      channelOptions,
    );
    const retailStage =
      channel.name === "Distribuidor"
        ? calculateForward(firstStage.price, channel.retailRate, 0, retailTax, retailOptions)
        : null;
    return {
      ...firstStage,
      comparedPrice: retailStage?.price ?? firstStage.price,
      retailStage,
      calculatedCost,
    };
  });
  const activeComparisons = channelResults
    .map((resultItem, index) => ({ ...resultItem, channel: channels[index], index }))
    .filter((item) => item.channel.active);
  const maxComparison = Math.max(
    ...activeComparisons.map((item) => item.comparedPrice).filter(Number.isFinite),
    1,
  );
  const sensitivityRates = [0.1, 0.2, 0.25, 0.3, 0.35, 0.4];
  const sensitivity = sensitivityRates.map((rate) => {
    const sensitivityOptions = { ...calcOptions, rateType: marginType };
    const sensitivityPurchase =
      mode === "forward"
        ? baseValue
        : reversePrice(targetValue, rate, expenses, tax, sensitivityOptions);
    return calculateForward(
      sensitivityPurchase,
      rate,
      expenses,
      tax,
      sensitivityOptions,
    );
  });

  function selectProduct(nextCode: string) {
    setTaxOverrides({});
    setCode(nextCode);
    const next = products[nextCode];
    if (next) {
      setProductType(next.categoriaFiscal);
      setNcm(next.ncm ?? "");
    }
  }

  function editTax(key: keyof Omit<Tax, "extraTaxes">, value: number) {
    setTaxOverrides((current) => ({ ...current, [key]: value }));
  }

  function updateChannel(index: number, changes: Partial<Channel>) {
    setChannels((current) =>
      current.map((channel, channelIndex) =>
        channelIndex === index ? { ...channel, ...changes } : channel,
      ),
    );
  }

  function applyTaxRule(rule: TaxRule) {
    const nextUf =
      rule.scope === "UF"
        ? rule.scopeValue
        : REGIONS[rule.scopeValue]?.includes(uf)
          ? uf
          : REGIONS[rule.scopeValue]?.[0] ?? uf;
    setUf(nextUf);
    setNcm(rule.ncm);
    setProductType(rule.productType);
    setTaxOverrides({});
    setTaxCenterOpen(false);
    setNotice(`Regra de ${rule.productType || `NCM ${rule.ncm}`} aplicada para ${nextUf}.`);
  }

  async function loadFile(file: File) {
    try {
      const XLSX = await import("xlsx");
      const workbook = XLSX.read(await file.arrayBuffer(), { type: "array" });
      const sheet = workbook.Sheets[workbook.SheetNames[0]];
      const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, {
        defval: "",
      });
      const parsed = rows
        .map((row) => {
          const scopeRaw = normalize(fieldValue(row, ["ESCOPO", "NIVEL"]));
          const region = normalize(fieldValue(row, ["REGIONAL", "REGIAO"]));
          const state = normalize(fieldValue(row, ["UF", "ESTADO"]));
          const scope: "UF" | "REGIONAL" =
            scopeRaw === "REGIONAL" || (!state && region) ? "REGIONAL" : "UF";
          const scopeValue = scope === "UF" ? state : region;
          const parsedRule: TaxRule = {
            id: "",
            scope,
            scopeValue,
            ncm: String(fieldValue(row, ["NCM"]) ?? "").replace(/\D/g, ""),
            productType: normalize(
              fieldValue(row, ["TIPO PRODUTO", "TIPO", "CATEGORIA", "CLASSIFICACAO"]),
            ),
            ipi: parseRate(fieldValue(row, ["IPI"])),
            mva: parseRate(fieldValue(row, ["MVA"])),
            icmsOut: parseRate(fieldValue(row, ["ICMS SAIDA", "ICMS OUT"])),
            icmsIn: parseRate(fieldValue(row, ["ICMS ENTRADA", "ICMS IN"])),
            fcp: parseRate(fieldValue(row, ["FCP"])),
            pisCofins: parseRate(fieldValue(row, ["PIS COFINS", "PIS/COFINS"])),
            extraTaxes: [],
          };
          return parsedRule;
        })
        .filter((rule) => rule.scopeValue && (rule.ncm || rule.productType));
      setImportRows(parsed);
      setNotice(
        parsed.length
          ? `${parsed.length} regras lidas. Revise a amostra e confirme a importação.`
          : "Não encontrei regras válidas. Use as colunas do modelo.",
      );
    } catch {
      setNotice("Não foi possível ler o arquivo. Use XLSX, XLS ou CSV.");
    }
  }

  async function saveRules(nextRules: TaxRule[]) {
    setSaving(true);
    try {
      const response = await fetch("/api/tax-rules", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rules: nextRules }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error);
      const refreshed = await fetch("/api/tax-rules").then((item) => item.json());
      setRules((refreshed.rules ?? []).map(mapDbRule));
      setImportRows([]);
      setActiveTaxTab("rules");
      setNotice(`${payload.saved} regras fiscais gravadas com sucesso.`);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Falha ao gravar regras.");
    } finally {
      setSaving(false);
    }
  }

  async function deleteRule(id: string) {
    const response = await fetch(`/api/tax-rules?id=${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
    if (response.ok) setRules((current) => current.filter((rule) => rule.id !== id));
  }

  async function saveProduct(next: Product) {
    setSaving(true);
    try {
      const response = await fetch("/api/products", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          code: next.codigo,
          description: next.descricao,
          unitsPerBox: next.cxEmb,
          classification: next.classificacao,
          fiscalCategory: next.categoriaFiscal,
          ncm: next.ncm,
        }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error);
      setCustomProducts((current) => ({ ...current, [next.codigo]: next }));
      selectProduct(next.codigo);
      setProductCenterOpen(false);
      setNotice(`Produto ${next.codigo} cadastrado com sucesso.`);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Falha ao cadastrar produto.");
    } finally {
      setSaving(false);
    }
  }

  async function saveChannelCategory(category: ChannelCategory, previousName?: string) {
    setSaving(true);
    try {
      const response = await fetch("/api/channel-categories", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: category.id.startsWith("new-") ? undefined : category.id,
          name: category.name,
        }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error);
      const saved = { id: String(payload.id), name: String(payload.name) };
      setChannelCategories((current) =>
        current.some((item) => item.id === category.id)
          ? current.map((item) => item.id === category.id ? saved : item)
          : [...current, saved],
      );
      setChannels((current) => {
        if (previousName) {
          return current.map((channel) =>
            channel.name === previousName ? { ...channel, name: saved.name } : channel,
          );
        }
        return [...current, newChannel(saved.name)];
      });
      setNotice(previousName ? "Categoria de canal atualizada." : "Categoria de canal cadastrada.");
      return saved;
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Falha ao salvar categoria de canal.");
      return null;
    } finally {
      setSaving(false);
    }
  }

  async function deleteChannelCategory(category: ChannelCategory) {
    setSaving(true);
    try {
      const response = await fetch(`/api/channel-categories?id=${encodeURIComponent(category.id)}`, {
        method: "DELETE",
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error);
      setChannelCategories((current) => current.filter((item) => item.id !== category.id));
      setChannels((current) => current.filter((channel) => channel.name !== category.name));
      setNotice("Categoria de canal excluída.");
      return true;
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Falha ao excluir categoria de canal.");
      return false;
    } finally {
      setSaving(false);
    }
  }

  function downloadTemplate() {
    const csv = [
      "ESCOPO,REGIONAL,UF,NCM,TIPO PRODUTO,IPI,MVA,ICMS SAIDA,ICMS ENTRADA,FCP,PIS COFINS",
      "REGIONAL,SUDESTE,,2204.21.00,VINHOS NACIONAIS,6.5%,0%,25%,12%,0%,9.25%",
      "UF,,SP,2009.61.00,SUCOS,0%,45.78%,18%,12%,0%,9.25%",
    ].join("\n");
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    link.download = "modelo_impostos_regional_ncm.csv";
    link.click();
    URL.revokeObjectURL(link.href);
  }

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand">
          <div className="brand-mark"><Calculator size={22} /></div>
          <div>
            <strong>Central de Precificação</strong>
            <span>Inteligência comercial & fiscal</span>
            <small className="brand-author">by Anderson de Araujo (elaborado e atualizado pelo autor)</small>
          </div>
        </div>
        <nav className="main-nav" aria-label="Áreas da precificação">
          <button className={view === "simulator" ? "active" : ""} onClick={() => setView("simulator")}>
            <Calculator size={16} /> Simulador fiscal
          </button>
          <button className={view === "channels" ? "active" : ""} onClick={() => setView("channels")}>
            <BarChart3 size={16} /> Comparação de canais
          </button>
        </nav>
        <div className="top-actions">
          <div className="base-chip"><Database size={15} /> {Object.keys(products).length} produtos · 27 UFs</div>
          <button className="btn btn-secondary" onClick={() => setProductCenterOpen(true)}>
            <PackagePlus size={17} /> Cadastrar produto
          </button>
          <button className="btn btn-primary" onClick={() => setTaxCenterOpen(true)}>
            <BadgePercent size={17} /> Cadastrar impostos
          </button>
        </div>
      </header>

      <main className="workspace">
        <section className="hero-panel">
          <div>
            <span className="eyebrow">Simulador fiscal por produto e destino</span>
            <h1>Do custo ao preço de ponta, com a regra fiscal certa.</h1>
            <p>
              Selecione o produto, o estado e a classificação. O sistema prioriza
              NCM, depois tipo de produto, com regras específicas por UF ou regional.
            </p>
          </div>
          <div className="rule-card">
            <span>Regra aplicada</span>
            <strong><ShieldCheck size={18} /> {ruleLabel}</strong>
            <small>{customRule ? "Regra personalizada" : "Fallback da base original"}</small>
          </div>
        </section>

        {notice && (
          <div className="notice">
            <span>{notice}</span>
            <button aria-label="Fechar aviso" onClick={() => setNotice("")}><X size={16} /></button>
          </div>
        )}

        <section className="context-card card">
          <div className="section-heading">
            <div className="section-number">01</div>
            <div><h2>Produto e destino</h2><p>Contexto usado para localizar a tributação.</p></div>
          </div>
          <div className="context-grid">
            <label>
              <span>Código do produto</span>
              <div className="input-icon"><Search size={16} />
                <input
                  list="products"
                  value={code}
                  onChange={(event) => selectProduct(event.target.value)}
                  placeholder="Digite o código"
                />
              </div>
              <datalist id="products">
                {Object.values(products).map((item) => (
                  <option key={item.codigo} value={item.codigo}>{item.descricao}</option>
                ))}
              </datalist>
            </label>
            <label className="product-description">
              <span>Produto identificado</span>
              <div className="product-display">
                <strong>{product.descricao}</strong>
                <small>{product.cxEmb} unidades por caixa · {product.classificacao}</small>
              </div>
            </label>
            <label>
              <span>UF de destino</span>
              <select value={uf} onChange={(event) => { setUf(event.target.value); setTaxOverrides({}); }}>
                {UFS.map((state) => <option key={state}>{state}</option>)}
              </select>
              <small>{regionForUf(uf)}</small>
            </label>
            <label>
              <span>NCM</span>
              <input value={ncm} onChange={(event) => { setNcm(event.target.value); setTaxOverrides({}); }} placeholder="Ex.: 2009.61.00" />
            </label>
            <label>
              <span>Tipo de produto</span>
              <select value={productType} onChange={(event) => { setProductType(event.target.value); setTaxOverrides({}); }}>
                {availableProductTypes.map((type) => <option key={type}>{type}</option>)}
              </select>
              {customRule && <small>Regra personalizada aplicada automaticamente.</small>}
            </label>
          </div>
        </section>

        {view === "simulator" ? (
        <section className="calculator-grid">
          <article className="card calculation-card">
            <div className="section-heading">
              <div className="section-number">02</div>
              <div><h2>Cálculo principal</h2><p>Simule nos dois sentidos.</p></div>
            </div>
            <div className="mode-switch">
              <button className={mode === "forward" ? "active" : ""} onClick={() => setMode("forward")}>
                Custo <ChevronRight size={15} /> Venda
              </button>
              <button className={mode === "reverse" ? "active" : ""} onClick={() => setMode("reverse")}>
                Venda <ChevronRight size={15} /> Custo máximo
              </button>
            </div>
            <div className="form-grid four">
              {mode === "forward" ? (
                <MoneyInput label="Preço de custo unitário" value={baseValue} onChange={setBaseValue} />
              ) : (
                <MoneyInput label="Preço de venda desejado" value={targetValue} onChange={setTargetValue} />
              )}
              <label>
                <span>Tipo de rentabilidade</span>
                <select value={marginType} onChange={(event) => setMarginType(event.target.value as MarginType)}>
                  <option value="margin">Margem sobre a venda</option>
                  <option value="markup">Markup sobre o custo</option>
                </select>
              </label>
              <PercentInput label={marginType === "margin" ? "Margem do cliente" : "Markup do cliente"} value={margin} onChange={setMargin} />
              <PercentInput label="Outras despesas" value={expenses} onChange={setExpenses} />
            </div>
            <div className="calculation-settings">
              <div className="credit-choice">
                <span>Créditos fiscais</span>
                <label className="check-option"><input type="checkbox" checked={effectiveCreditIcms} onChange={(event) => setIcmsCreditMode(event.target.checked ? "yes" : "no")} /> ICMS</label>
                <label className="check-option"><input type="checkbox" checked={creditPis} onChange={(event) => setCreditPis(event.target.checked)} /> PIS/COFINS</label>
                <small>Sugestão: {willHaveSt ? "ICMS desmarcado por haver ST" : "ICMS marcado por não haver ST"}. Você pode alterar.</small>
                {icmsCreditMode !== "auto" && <button className="text-btn" onClick={() => setIcmsCreditMode("auto")}>Restaurar sugestão</button>}
              </div>
              <label>
                <span>Tratamento de substituição tributária</span>
                <select value={stMode} onChange={(event) => setStMode(event.target.value as StMode)}>
                  <option value="auto">Sugestão automática ({tax.mva > 0 ? "com ST" : "sem ST"})</option>
                  <option value="st">Forçar cálculo com ST</option>
                  <option value="no_st">Forçar cálculo sem ST</option>
                </select>
              </label>
            </div>
            <div className="result-hero">
              <div>
                <span>{mode === "forward" ? "Preço de venda unitário" : "Custo máximo unitário"}</span>
                <strong>{money(mode === "forward" ? result.price : purchase)}</strong>
                <small>
                  {money((mode === "forward" ? result.price : purchase) * product.cxEmb)} por caixa
                </small>
              </div>
              <div className="margin-badge"><BadgePercent size={18} /> {pct(margin, 1)} {marginType}</div>
            </div>
            <div className="breakdown">
              <Breakdown label="Custo informado" value={money(result.purchase)} />
              <Breakdown label="IPI" value={money(result.ipiValue)} />
              <Breakdown label="ICMS-ST + FCP-ST" value={money(result.stValue)} />
              <Breakdown label="Créditos fiscais" value={`− ${money(result.credits)}`} positive />
              <Breakdown label="Custo líquido fiscal" value={money(result.netCost)} strong />
              <Breakdown label="Impostos de saída" value={money(result.outputTaxes)} />
              <Breakdown label="Margem do cliente" value={money(result.marginValue)} />
            </div>
            <div className="formula-box">
              {result.hasSt ? (
                <>
                  <strong>Fórmula com MVA/ST</strong>
                  <p>Base MVA = (preço base + IPI) × (1 + MVA).</p>
                  <p>ICMS-ST = máx[0; Base MVA × ICMS saída − preço base × ICMS entrada].</p>
                  <p>Custo líquido = preço base + IPI + ICMS-ST + FCP-ST − créditos fiscais selecionados.</p>
                  <p>{marginType === "margin" ? "Preço ponta = custo líquido fiscal ÷ [1 − margem cliente − PIS/COFINS saída − outras despesas]." : "Preço ponta = [custo líquido fiscal × (1 + markup)] ÷ [1 − PIS/COFINS saída − outras despesas]."}</p>
                </>
              ) : (
                <>
                  <strong>Fórmula sem MVA/ST</strong>
                  <p>Custo líquido = preço base + IPI − créditos fiscais selecionados.</p>
                  <p>{marginType === "margin" ? "Preço ponta = custo líquido fiscal ÷ [1 − margem cliente − ICMS saída − FCP − PIS/COFINS saída − outras despesas]." : "Preço ponta = [custo líquido fiscal × (1 + markup)] ÷ [1 − ICMS saída − FCP − PIS/COFINS saída − outras despesas]."}</p>
                </>
              )}
            </div>
          </article>

          <aside className="card tax-summary">
            <div className="section-heading compact">
              <div><h2>Impostos aplicados</h2><p>Percentuais editados na central fiscal.</p></div>
              <button className="icon-btn" aria-label="Abrir configurações de impostos" onClick={() => setTaxCenterOpen(true)}>
                <Settings2 size={18} />
              </button>
            </div>
            <div className="tax-grid">
              <EditableTaxValue label="IPI" value={tax.ipi} changed={taxOverrides.ipi !== undefined} onChange={(value) => editTax("ipi", value)} />
              <EditableTaxValue label="MVA" value={tax.mva} changed={taxOverrides.mva !== undefined} onChange={(value) => editTax("mva", value)} />
              <EditableTaxValue label="ICMS saída" value={tax.icmsSai} changed={taxOverrides.icmsSai !== undefined} onChange={(value) => editTax("icmsSai", value)} />
              <EditableTaxValue label="ICMS entrada" value={tax.icmsEnt} changed={taxOverrides.icmsEnt !== undefined} onChange={(value) => editTax("icmsEnt", value)} />
              <EditableTaxValue label="FCP" value={tax.fcp} changed={taxOverrides.fcp !== undefined} onChange={(value) => editTax("fcp", value)} />
              <EditableTaxValue label="PIS/COFINS" value={tax.pisCofins} changed={taxOverrides.pisCofins !== undefined} onChange={(value) => editTax("pisCofins", value)} />
              {tax.extraTaxes.map((item) => <TaxValue key={item.name} label={item.name} value={item.rate} />)}
            </div>
            <div className="tax-actions">
              <small>Valores sugeridos pela regra fiscal. Clique em qualquer percentual para alterar.</small>
              {Object.keys(taxOverrides).length > 0 && <button className="text-btn" onClick={() => setTaxOverrides({})}>Restaurar todos</button>}
              <button className="btn btn-secondary compact-btn" onClick={() => { setActiveTaxTab("manual"); setTaxCenterOpen(true); }}><Plus size={15} /> Cadastrar tipo de produto</button>
            </div>
            <div className="logic-note">
              <ShieldCheck size={18} />
              <p><strong>Ordem de prioridade</strong>NCM + UF → tipo + UF → NCM + regional → tipo + regional → base original.</p>
            </div>
            <div className="calculation-trace">
              <div className="trace-title"><SlidersHorizontal size={16} /><strong>Passo a passo do cálculo</strong></div>
              <TraceRow step="1" label="Preço de entrada" formula="Valor informado" value={money(result.purchase)} />
              <TraceRow step="2" label="IPI" formula={`${money(result.purchase)} × ${pct(tax.ipi)}`} value={money(result.ipiValue)} />
              {result.hasSt && <TraceRow step="3" label="Base presumida MVA" formula={`(entrada + IPI) × (1 + ${pct(tax.mva)})`} value={money(result.mvaBase)} />}
              <TraceRow step={result.hasSt ? "4" : "3"} label={result.hasSt ? "ICMS-ST + FCP-ST" : "ICMS/FCP na saída"} formula={result.hasSt ? "ST calculada na entrada" : `${pct(tax.icmsSai + tax.fcp)} sobre a saída`} value={result.hasSt ? money(result.stValue) : money(result.outputTaxes)} />
              <TraceRow step={result.hasSt ? "5" : "4"} label="Crédito de ICMS" formula={effectiveCreditIcms ? `${money(result.purchase)} × ${pct(tax.icmsEnt)}` : result.hasSt ? "Não creditado novamente no PDV por haver ST" : "Não aproveitado"} value={`− ${money(result.icmsCredit)}`} />
              <TraceRow step={result.hasSt ? "6" : "5"} label="Crédito de PIS/COFINS" formula={creditPis ? `${money(result.purchase)} × ${pct(tax.pisCofins)}` : "Não aproveitado"} value={`− ${money(result.pisCredit)}`} />
              <TraceRow step={result.hasSt ? "7" : "6"} label="Custo líquido fiscal" formula="Entrada + tributos − créditos" value={money(result.netCost)} strong />
              <TraceRow step={result.hasSt ? "8" : "7"} label={marginType === "margin" ? "Preço com margem" : "Preço com markup"} formula={marginType === "margin" ? "Custo ÷ (1 − margem − impostos)" : "Custo × (1 + markup) ÷ (1 − impostos)"} value={money(result.price)} strong />
            </div>
          </aside>
        </section>
        ) : (
          <ChannelComparison
            channels={channels}
            setChannels={setChannels}
            results={channelResults}
            activeResults={activeComparisons}
            maxComparison={maxComparison}
            product={product}
            channelOptions={channelCategories.map((item) => item.name)}
            manageChannels={() => setChannelCenterOpen(true)}
          />
        )}

        {view === "simulator" && (
          <section className="card sensitivity-card">
            <div className="section-heading">
              <div className="section-number">S</div>
              <div>
                <h2>Sensibilidade por margem do cliente</h2>
                <p>Faixas de preço calculadas com o mesmo produto, estado, impostos, créditos e tratamento de ST.</p>
              </div>
            </div>
            <div className="table-wrap">
              <table className="sensitivity-table">
                <thead>
                  <tr>
                    <th>Margem / Markup</th>
                    <th>Preço Panizzon un.</th>
                    <th>Custo líquido fiscal cliente</th>
                    <th>Preço ponta un.</th>
                    <th>Preço ponta caixa</th>
                    <th>Leitura</th>
                  </tr>
                </thead>
                <tbody>
                  {sensitivity.map((item, index) => (
                    <tr key={sensitivityRates[index]}>
                      <td><strong>{pct(sensitivityRates[index], 1)} {marginType === "margin" ? "margem" : "markup"}</strong></td>
                      <td>{money(item.purchase)}</td>
                      <td>{money(item.netCost)}</td>
                      <td><strong>{money(item.price)}</strong></td>
                      <td>{money(item.price * product.cxEmb)}</td>
                      <td><span className={item.hasSt ? "reading-pill st" : "reading-pill"}>{item.hasSt ? "Com MVA/ST" : "Sem MVA/ST"}</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}

        {view === "simulator" && <section className="card cascade-card compact-comparison">
          <div className="section-heading">
            <div className="section-number">03</div>
            <div>
              <h2>Resumo da comparação</h2>
              <p>A análise completa dos seis canais está disponível no menu “Comparação de canais”.</p>
            </div>
          </div>
          <div className="cascade">
            {channels.filter((channel) => channel.active).slice(0, 3).map((channel) => {
              const index = channels.indexOf(channel);
              const item = channelResults[index];
              return (
                <div key={index}>
                  <article className="channel-row summary-channel-row">
                    <div className="channel-index">{index + 1}</div>
                    <div className="summary-channel-main">
                      <div className="summary-channel-head">
                        <label>
                          <span>Canal</span>
                          <select value={channel.name} onChange={(event) => updateChannel(index, { name: event.target.value })}>
                            {channelCategories.map((option) => <option key={option.id}>{option.name}</option>)}
                          </select>
                        </label>
                        <div>
                          <span>Sentido do cálculo</span>
                          <div className="mini-switch">
                            <button className={channel.direction === "forward" ? "active" : ""} onClick={() => updateChannel(index, { direction: "forward" })}>Custo → ponta</button>
                            <button className={channel.direction === "reverse" ? "active" : ""} onClick={() => updateChannel(index, { direction: "reverse" })}>Ponta → custo</button>
                          </div>
                        </div>
                      </div>
                      <div className="summary-channel-fields">
                        {channel.direction === "forward" ? (
                          <MoneyInput label="Custo de entrada" value={channel.cost} onChange={(value) => updateChannel(index, { cost: value })} />
                        ) : (
                          <MoneyInput label={channel.name === "Distribuidor" ? "Preço final no varejo/revendedor" : "Preço final na ponta"} value={channel.targetPrice} onChange={(value) => updateChannel(index, { targetPrice: value })} />
                        )}
                        <label><span>Modelo</span><select value={channel.rateType} onChange={(event) => updateChannel(index, { rateType: event.target.value as MarginType })}><option value="margin">Margem</option><option value="markup">Markup</option></select></label>
                        <PercentInput label={channel.rateType === "margin" ? "Margem do canal" : "Markup do canal"} value={channel.rate} onChange={(value) => updateChannel(index, { rate: value })} />
                        {channel.name === "Distribuidor" && (
                          <PercentInput label={channel.retailRateType === "margin" ? "Margem varejo/revenda" : "Markup varejo/revenda"} value={channel.retailRate} onChange={(value) => updateChannel(index, { retailRate: value, completeChain: true })} />
                        )}
                      </div>
                    </div>
                    <ArrowLeftRight className="row-arrow" size={19} />
                    <div className="channel-price">
                      <span>{channel.direction === "forward" ? (channel.name === "Distribuidor" ? "Preço final varejo/revendedor" : "Preço calculado na ponta") : "Custo máximo de entrada"}</span>
                      <strong>{money(channel.direction === "forward" ? item.comparedPrice : item.calculatedCost)}</strong>
                      <small>{money((channel.direction === "forward" ? item.comparedPrice : item.calculatedCost) * product.cxEmb)} / caixa</small>
                      {channel.name === "Distribuidor" && <em>Distribuidor → varejo/revendedor → consumidor</em>}
                    </div>
                  </article>
                </div>
              );
            })}
          </div>
          <button className="btn btn-primary comparison-link" onClick={() => setView("channels")}><BarChart3 size={16} /> Abrir comparação completa</button>
        </section>}
      </main>

      {taxCenterOpen && (
        <TaxCenter
          tab={activeTaxTab}
          setTab={setActiveTaxTab}
          close={() => setTaxCenterOpen(false)}
          fileRef={fileRef}
          loadFile={loadFile}
          importRows={importRows}
          saveRules={saveRules}
          saving={saving}
          rules={rules}
          deleteRule={deleteRule}
          downloadTemplate={downloadTemplate}
          notice={notice}
          applyRule={applyTaxRule}
        />
      )}
      {productCenterOpen && (
        <ProductCenter
          close={() => setProductCenterOpen(false)}
          saveProduct={saveProduct}
          saving={saving}
          types={Array.from(new Set([...TYPES, ...Object.values(customProducts).map((item) => item.categoriaFiscal)])).sort()}
        />
      )}
      {channelCenterOpen && (
        <ChannelCategoryCenter
          categories={channelCategories}
          close={() => setChannelCenterOpen(false)}
          saveCategory={saveChannelCategory}
          deleteCategory={deleteChannelCategory}
          saving={saving}
        />
      )}
    </div>
  );
}

function mapDbProduct(row: Record<string, unknown>): Product {
  return {
    codigo: String(row.code ?? ""),
    descricao: String(row.description ?? ""),
    cxEmb: Number(row.units_per_box ?? row.unitsPerBox ?? 1),
    classificacao: String(row.classification ?? ""),
    categoriaFiscal: String(row.fiscal_category ?? row.fiscalCategory ?? ""),
    ncm: String(row.ncm ?? ""),
  };
}

function mapDbRule(row: Record<string, unknown>): TaxRule {
  let extraTaxes: ExtraTax[] = [];
  try {
    const parsed = JSON.parse(String(row.extra_taxes ?? row.extraTaxes ?? "[]"));
    if (Array.isArray(parsed)) {
      extraTaxes = parsed
        .map((item) => ({ name: String(item?.name ?? ""), rate: Number(item?.rate ?? 0) }))
        .filter((item) => item.name && Number.isFinite(item.rate));
    }
  } catch {
    extraTaxes = [];
  }
  return {
    id: String(row.id),
    scope: String(row.scope) === "REGIONAL" ? "REGIONAL" : "UF",
    scopeValue: String(row.scope_value ?? row.scopeValue ?? ""),
    ncm: String(row.ncm ?? ""),
    productType: String(row.product_type ?? row.productType ?? ""),
    ipi: Number(row.ipi ?? 0),
    mva: Number(row.mva ?? 0),
    icmsOut: Number(row.icms_out ?? row.icmsOut ?? 0),
    icmsIn: Number(row.icms_in ?? row.icmsIn ?? 0),
    fcp: Number(row.fcp ?? 0),
    pisCofins: Number(row.pis_cofins ?? row.pisCofins ?? 0),
    extraTaxes,
    updatedAt: String(row.updated_at ?? row.updatedAt ?? ""),
  };
}

function TraceRow({
  step,
  label,
  formula,
  value,
  strong,
}: {
  step: string;
  label: string;
  formula: string;
  value: string;
  strong?: boolean;
}) {
  return (
    <div className={strong ? "trace-row strong" : "trace-row"}>
      <span className="trace-step">{step}</span>
      <div><b>{label}</b><small>{formula}</small></div>
      <strong>{value}</strong>
    </div>
  );
}

function ChannelComparison({
  channels,
  setChannels,
  results,
  activeResults,
  maxComparison,
  product,
  channelOptions,
  manageChannels,
}: {
  channels: Channel[];
  setChannels: React.Dispatch<React.SetStateAction<Channel[]>>;
  results: Array<CalcResult & { comparedPrice: number; retailStage: CalcResult | null; calculatedCost: number }>;
  activeResults: Array<CalcResult & { comparedPrice: number; retailStage: CalcResult | null; calculatedCost: number; channel: Channel; index: number }>;
  maxComparison: number;
  product: Product;
  channelOptions: string[];
  manageChannels: () => void;
}) {
  const [comparisonBaseName, setComparisonBaseName] = useState("");
  function update(index: number, changes: Partial<Channel>) {
    setChannels((current) =>
      current.map((channel, channelIndex) =>
        channelIndex === index ? { ...channel, ...changes } : channel,
      ),
    );
  }
  const comparisonBase =
    activeResults.find((item) => item.channel.name === comparisonBaseName) ??
    [...activeResults].sort((a, b) => a.comparedPrice - b.comparedPrice)[0];
  return (
    <section className="comparison-page">
      <div className="comparison-intro card">
        <div className="section-heading">
          <div className="section-number">03</div>
          <div><h2>Comparação de canais</h2><p>Ative de dois a seis canais e ajuste cada cenário de forma independente.</p></div>
        </div>
        <div className="comparison-intro-actions">
          <div className="comparison-summary">
            <div><span>Canais ativos</span><strong>{activeResults.length}</strong></div>
            <div><span>Produto</span><strong>{product.codigo}</strong></div>
            <div><span>Embalagem</span><strong>{product.cxEmb} un.</strong></div>
          </div>
          <button className="btn btn-secondary" onClick={manageChannels}><Settings2 size={16} /> Gerenciar canais</button>
        </div>
      </div>

      <div className="channel-config-list">
        {channels.map((channel, index) => {
          const item = results[index];
          return (
            <article className={channel.active ? "channel-config card active" : "channel-config card"} key={channel.name}>
              <div className="channel-config-head">
                <label className="channel-toggle">
                  <input type="checkbox" checked={channel.active} onChange={(event) => update(index, { active: event.target.checked })} />
                  <select
                    className="channel-name-select"
                    aria-label="Categoria do canal"
                    value={channel.name}
                    onClick={(event) => event.stopPropagation()}
                    onChange={(event) => update(index, { name: event.target.value })}
                  >
                    {channelOptions.map((option) => <option key={option}>{option}</option>)}
                  </select>
                </label>
                {channel.active && <div className="channel-result-chip"><span>Preço comparado</span><strong>{money(item.comparedPrice)}</strong></div>}
              </div>
              {channel.active ? (
                <>
                  <div className="channel-direction">
                    <span>Sentido do cálculo</span>
                    <div className="mini-switch">
                      <button className={channel.direction === "forward" ? "active" : ""} onClick={() => update(index, { direction: "forward" })}>Custo → PDV</button>
                      <button className={channel.direction === "reverse" ? "active" : ""} onClick={() => update(index, { direction: "reverse" })}>PDV → custo máximo</button>
                    </div>
                    <small>Usando {product.codigo} · {product.categoriaFiscal} · contexto fiscal selecionado acima.</small>
                  </div>
                  <div className="channel-fields">
                    {channel.direction === "forward" ? (
                      <MoneyInput label="Custo de entrada" value={channel.cost} onChange={(value) => update(index, { cost: value })} />
                    ) : (
                      <MoneyInput label={channel.name === "Distribuidor" ? "Preço final desejado no varejo/revendedor" : "Preço desejado no PDV"} value={channel.targetPrice} onChange={(value) => update(index, { targetPrice: value })} />
                    )}
                    <label><span>Modelo</span><select value={channel.rateType} onChange={(event) => update(index, { rateType: event.target.value as MarginType })}><option value="margin">Margem</option><option value="markup">Markup</option></select></label>
                    <PercentInput label={channel.rateType === "margin" ? "Margem estimada" : "Markup estimado"} value={channel.rate} onChange={(value) => update(index, { rate: value })} />
                    <PercentInput label="Outras despesas" value={channel.expenses} onChange={(value) => update(index, { expenses: value })} />
                    {channel.name !== "Distribuidor" && <PercentInput label="ICMS entrada considerado" value={channel.retailIcmsIn} onChange={(value) => update(index, { retailIcmsIn: value })} />}
                    {channel.name !== "Distribuidor" && <PercentInput label="ICMS saída considerado" value={channel.retailIcmsOut} onChange={(value) => update(index, { retailIcmsOut: value })} />}
                    <div className="channel-output">
                      <span>{channel.direction === "forward" ? "Preço do canal" : "Custo máximo calculado"}</span>
                      <strong>{money(channel.direction === "forward" ? item.price : item.calculatedCost)}</strong>
                      <small>{money((channel.direction === "forward" ? item.price : item.calculatedCost) * product.cxEmb)} / caixa</small>
                    </div>
                  </div>
                  {channel.name === "Distribuidor" && (
                    <div className="distributor-chain">
                      <div className="chain-title"><strong>Cadeia completa obrigatória</strong><small>Na etapa varejista, o ST e o IPI ficam zerados porque já foram recolhidos anteriormente. O ICMS permanece editável.</small></div>
                        <div className="chain-flow">
                          <div><span>Custo do distribuidor</span><strong>{money(item.calculatedCost)}</strong></div>
                          <ChevronRight size={18} />
                          <div><span>Distribuidor → cliente</span><strong>{money(item.price)}</strong></div>
                          <ChevronRight size={18} />
                          <label><span>Modelo varejista</span><select value={channel.retailRateType} onChange={(event) => update(index, { retailRateType: event.target.value as MarginType })}><option value="margin">Margem</option><option value="markup">Markup</option></select></label>
                          <PercentInput label={channel.retailRateType === "margin" ? "Margem varejista" : "Markup varejista"} value={channel.retailRate} onChange={(value) => update(index, { retailRate: value })} />
                          <PercentInput label="ICMS entrada varejista" value={channel.retailIcmsIn} onChange={(value) => update(index, { retailIcmsIn: value })} />
                          <PercentInput label="ICMS saída varejista" value={channel.retailIcmsOut} onChange={(value) => update(index, { retailIcmsOut: value })} />
                          <div className="st-zero-output"><span>ST nesta etapa</span><strong>0,00%</strong></div>
                          <div className="pdv-output"><span>Preço final PDV</span><strong>{money(item.retailStage?.price ?? item.price)}</strong></div>
                        </div>
                    </div>
                  )}
                </>
              ) : (
                <div className="channel-placeholder"><Plus size={16} /> Ative este canal quando quiser incluí-lo na comparação.</div>
              )}
            </article>
          );
        })}
      </div>

      <div className="comparison-analysis">
        <section className="card bar-chart-card">
          <div className="section-heading compact"><div><h2>Preço final por canal</h2><p>O gráfico considera somente os canais ativados.</p></div><BarChart3 size={20} /></div>
          {activeResults.length >= 2 ? (
            <div className="bar-chart">
              {activeResults.map((item) => (
                <div className="bar-item" key={item.channel.name}>
                  <div className="bar-label"><span>{item.channel.name}</span><strong>{money(item.comparedPrice)}</strong></div>
                  <div className="bar-track"><div className="bar-fill" style={{ width: `${Math.max(3, item.comparedPrice / maxComparison * 100)}%` }} /></div>
                </div>
              ))}
            </div>
          ) : <div className="empty-chart">Ative pelo menos dois canais para comparar.</div>}
        </section>
        <section className="card differences-card">
          <div className="section-heading compact"><div><h2>Diferenças entre canais</h2><p>Escolha o canal que servirá como base dos valores e percentuais.</p></div><ArrowLeftRight size={20} /></div>
          {activeResults.length >= 2 && comparisonBase && (
            <>
              <label className="comparison-base-select">
                <span>Base da comparação</span>
                <select value={comparisonBase.channel.name} onChange={(event) => setComparisonBaseName(event.target.value)}>
                  {activeResults.map((item) => <option key={item.channel.name} value={item.channel.name}>{item.channel.name} · {money(item.comparedPrice)}</option>)}
                </select>
              </label>
              {activeResults.map((item) => {
              const difference = item.comparedPrice - comparisonBase.comparedPrice;
              return (
                <div className="difference-row" key={item.channel.name}>
                  <div><strong>{item.channel.name}</strong><small>vs. {comparisonBase.channel.name}</small></div>
                  <span>{difference === 0 ? "Base" : `${difference > 0 ? "+" : "−"} ${money(Math.abs(difference))}`}</span>
                  <b className={difference < 0 ? "negative-difference" : ""}>{difference === 0 ? "0,0%" : `${difference > 0 ? "+" : ""} ${pct(difference / comparisonBase.comparedPrice, 1)}`}</b>
                </div>
              );
              })}
            </>
          )}
        </section>
      </div>
    </section>
  );
}

function ChannelCategoryCenter({
  categories,
  close,
  saveCategory,
  deleteCategory,
  saving,
}: {
  categories: ChannelCategory[];
  close: () => void;
  saveCategory: (category: ChannelCategory, previousName?: string) => Promise<ChannelCategory | null>;
  deleteCategory: (category: ChannelCategory) => Promise<boolean>;
  saving: boolean;
}) {
  const [drafts, setDrafts] = useState<ChannelCategory[]>(categories);
  const [newName, setNewName] = useState("");
  const [confirmDelete, setConfirmDelete] = useState("");

  async function addCategory() {
    const name = newName.trim();
    if (!name) return;
    const saved = await saveCategory({ id: `new-${Date.now()}`, name });
    if (saved) {
      setDrafts((current) => [...current, saved]);
      setNewName("");
    }
  }

  async function renameCategory(category: ChannelCategory) {
    const original = categories.find((item) => item.id === category.id);
    if (!original || original.name === category.name.trim()) return;
    const saved = await saveCategory({ ...category, name: category.name.trim() }, original.name);
    if (saved) {
      setDrafts((current) => current.map((item) => item.id === category.id ? saved : item));
    }
  }

  async function removeCategory(category: ChannelCategory) {
    if (confirmDelete !== category.id) {
      setConfirmDelete(category.id);
      return;
    }
    const deleted = await deleteCategory(category);
    if (deleted) {
      setDrafts((current) => current.filter((item) => item.id !== category.id));
      setConfirmDelete("");
    }
  }

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Gerenciar categorias de canais">
      <div className="product-center channel-category-center">
        <div className="modal-header">
          <div>
            <span className="eyebrow">Comparação de canais</span>
            <h2>Gerenciar categorias de canais</h2>
            <p>Cadastre, renomeie ou exclua os canais usados nos cenários comparativos.</p>
          </div>
          <button className="icon-btn" onClick={close} aria-label="Fechar"><X size={21} /></button>
        </div>
        <div className="modal-body">
          <div className="channel-category-add">
            <label>
              <span>Nova categoria de canal</span>
              <input
                value={newName}
                onChange={(event) => setNewName(event.target.value)}
                onKeyDown={(event) => { if (event.key === "Enter") void addCategory(); }}
                placeholder="Ex.: E-commerce"
              />
            </label>
            <button className="btn btn-primary" disabled={saving || !newName.trim()} onClick={() => void addCategory()}>
              <Plus size={16} /> Cadastrar
            </button>
          </div>
          <div className="channel-category-list">
            {drafts.map((category) => {
              const original = categories.find((item) => item.id === category.id);
              const changed = Boolean(original && original.name !== category.name.trim());
              return (
                <div className="channel-category-row" key={category.id}>
                  <label>
                    <span>Nome do canal</span>
                    <input
                      value={category.name}
                      onChange={(event) =>
                        setDrafts((current) => current.map((item) =>
                          item.id === category.id ? { ...item, name: event.target.value } : item,
                        ))
                      }
                    />
                  </label>
                  <button
                    className="btn btn-secondary"
                    disabled={saving || !changed || !category.name.trim()}
                    onClick={() => void renameCategory(category)}
                  >
                    <Check size={15} /> Salvar
                  </button>
                  <button
                    className={confirmDelete === category.id ? "btn danger confirm" : "btn danger"}
                    disabled={saving || categories.length <= 1}
                    onClick={() => void removeCategory(original ?? category)}
                  >
                    <Trash2 size={15} /> {confirmDelete === category.id ? "Confirmar" : "Excluir"}
                  </button>
                </div>
              );
            })}
          </div>
          <p className="channel-category-note">
            Ao renomear, os cálculos já configurados para esse canal são mantidos. É necessário conservar pelo menos uma categoria.
          </p>
        </div>
      </div>
    </div>
  );
}

function ProductCenter({
  close,
  saveProduct,
  saving,
  types,
}: {
  close: () => void;
  saveProduct: (product: Product) => void;
  saving: boolean;
  types: string[];
}) {
  const [product, setProduct] = useState<Product>({
    codigo: "",
    descricao: "",
    cxEmb: 1,
    classificacao: "",
    categoriaFiscal: types[0] ?? "SUCOS",
    ncm: "",
  });
  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Cadastro de produto">
      <div className="product-center">
        <div className="modal-header">
          <div><span className="eyebrow">Base de produtos</span><h2>Cadastrar produto</h2><p>O produto ficará disponível imediatamente no simulador e na comparação de canais.</p></div>
          <button className="icon-btn" onClick={close} aria-label="Fechar"><X size={21} /></button>
        </div>
        <div className="modal-body">
          <div className="form-grid two">
            <label><span>Código *</span><input value={product.codigo} onChange={(event) => setProduct({ ...product, codigo: event.target.value })} /></label>
            <label><span>Descrição *</span><input value={product.descricao} onChange={(event) => setProduct({ ...product, descricao: event.target.value })} /></label>
            <label><span>Unidades por caixa</span><input type="number" min="1" value={product.cxEmb} onChange={(event) => setProduct({ ...product, cxEmb: Number(event.target.value) })} /></label>
            <label><span>Classificação comercial</span><input value={product.classificacao} onChange={(event) => setProduct({ ...product, classificacao: event.target.value })} placeholder="Ex.: SUCO" /></label>
            <label><span>Tipo de produto *</span><input list="product-types" value={product.categoriaFiscal} onChange={(event) => setProduct({ ...product, categoriaFiscal: event.target.value.toUpperCase() })} /><datalist id="product-types">{types.map((type) => <option key={type}>{type}</option>)}</datalist></label>
            <label><span>NCM</span><input value={product.ncm} onChange={(event) => setProduct({ ...product, ncm: event.target.value })} placeholder="Ex.: 2009.61.00" /></label>
          </div>
          <div className="product-rule-note"><CheckCircle2 size={18} /><p>Ao selecionar este produto, o sistema procurará primeiro a regra do NCM e depois a regra do tipo de produto.</p></div>
          <button className="btn btn-primary full" disabled={saving || !product.codigo || !product.descricao || !product.categoriaFiscal} onClick={() => saveProduct(product)}><PackagePlus size={16} /> Salvar produto</button>
        </div>
      </div>
    </div>
  );
}

function MoneyInput({
  label,
  value,
  onChange,
}: {
  label: string;
  value: number;
  onChange: (value: number) => void;
}) {
  return (
    <label>
      <span>{label}</span>
      <div className="money-input"><b>R$</b><input type="number" min="0" step="0.01" value={value === 0 ? "" : value} placeholder="0,00" onChange={(event) => onChange(event.target.value === "" ? 0 : Number(event.target.value))} /></div>
    </label>
  );
}

function PercentInput({
  label,
  value,
  onChange,
}: {
  label: string;
  value: number;
  onChange: (value: number) => void;
}) {
  return (
    <label>
      <span>{label}</span>
      <div className="percent-input"><input type="number" min="0" max="99" step="0.1" value={value === 0 ? "" : Number((value * 100).toFixed(2))} placeholder="0,00" onChange={(event) => onChange(event.target.value === "" ? 0 : Number(event.target.value) / 100)} /><b>%</b></div>
    </label>
  );
}

function Breakdown({ label, value, positive, strong }: { label: string; value: string; positive?: boolean; strong?: boolean }) {
  return <div className={strong ? "breakdown-row strong" : "breakdown-row"}><span>{label}</span><b className={positive ? "positive" : ""}>{value}</b></div>;
}

function TaxValue({ label, value }: { label: string; value: number }) {
  return <div className="tax-value"><span>{label}</span><strong>{pct(value)}</strong></div>;
}

function EditableTaxValue({
  label,
  value,
  changed,
  onChange,
}: {
  label: string;
  value: number;
  changed: boolean;
  onChange: (value: number) => void;
}) {
  return (
    <label className={changed ? "tax-value editable changed" : "tax-value editable"}>
      <span>{label}{changed && <em>alterado</em>}</span>
      <div><input type="number" min="0" step="0.01" value={value === 0 ? "" : (value * 100).toFixed(2)} placeholder="0,00" onChange={(event) => onChange(event.target.value === "" ? 0 : Number(event.target.value) / 100)} /><b>%</b></div>
    </label>
  );
}

function TaxCenter({
  tab,
  setTab,
  close,
  fileRef,
  loadFile,
  importRows,
  saveRules,
  saving,
  rules,
  deleteRule,
  downloadTemplate,
  notice,
  applyRule,
}: {
  tab: "import" | "manual" | "rules";
  setTab: (tab: "import" | "manual" | "rules") => void;
  close: () => void;
  fileRef: React.RefObject<HTMLInputElement | null>;
  loadFile: (file: File) => void;
  importRows: TaxRule[];
  saveRules: (rules: TaxRule[]) => void;
  saving: boolean;
  rules: TaxRule[];
  deleteRule: (id: string) => void;
  downloadTemplate: () => void;
  notice: string;
  applyRule: (rule: TaxRule) => void;
}) {
  const [category, setCategory] = useState({ ncm: "", description: "" });
  const emptyStateRule = (scopeValue = "SP"): TaxRule => ({
    id: "",
    scope: "UF",
    scopeValue,
    ncm: "",
    productType: "",
    ipi: 0,
    mva: 0,
    icmsOut: 0.18,
    icmsIn: 0.12,
    fcp: 0,
    pisCofins: 0.0925,
    extraTaxes: [],
  });
  const [stateRules, setStateRules] = useState<TaxRule[]>([emptyStateRule()]);
  const updateStateRule = (index: number, patch: Partial<TaxRule>) =>
    setStateRules((current) => current.map((rule, itemIndex) => itemIndex === index ? { ...rule, ...patch } : rule));
  const rulesToSave = stateRules.map((rule) => ({
    ...rule,
    ncm: category.ncm,
    productType: category.description,
  }));
  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Central de impostos">
      <div className="tax-center">
        <div className="modal-header">
          <div><span className="eyebrow">Base fiscal</span><h2>Cadastro de impostos</h2><p>Regras por regional ou UF, classificadas por NCM ou tipo de produto.</p></div>
          <button className="icon-btn" onClick={close} aria-label="Fechar"><X size={21} /></button>
        </div>
        <div className="modal-tabs">
          <button className={tab === "import" ? "active" : ""} onClick={() => setTab("import")}><Upload size={16} /> Importar arquivo</button>
          <button className={tab === "manual" ? "active" : ""} onClick={() => setTab("manual")}><Plus size={16} /> Cadastro manual</button>
          <button className={tab === "rules" ? "active" : ""} onClick={() => setTab("rules")}><Database size={16} /> Regras ({rules.length})</button>
        </div>
        <div className="modal-body">
          {tab === "import" && (
            <>
              <div className="upload-zone" onClick={() => fileRef.current?.click()}>
                <div className="upload-icon"><FileSpreadsheet size={28} /></div>
                <strong>Selecione sua planilha de impostos</strong>
                <p>XLSX, XLS ou CSV · a primeira linha deve conter os títulos das colunas.</p>
                <button className="btn btn-primary"><Upload size={16} /> Escolher arquivo</button>
                <input ref={fileRef} type="file" accept=".xlsx,.xls,.csv" hidden onChange={(event) => event.target.files?.[0] && loadFile(event.target.files[0])} />
              </div>
              <button className="template-link" onClick={downloadTemplate}><Download size={15} /> Baixar modelo de importação</button>
              <div className="expected-columns">
                <strong>Colunas reconhecidas</strong>
                <div>{["ESCOPO", "REGIONAL", "UF", "NCM", "TIPO PRODUTO", "IPI", "MVA", "ICMS SAÍDA", "ICMS ENTRADA", "FCP", "PIS/COFINS"].map((column) => <span key={column}>{column}</span>)}</div>
              </div>
              {importRows.length > 0 && (
                <div className="import-preview">
                  <div className="preview-title"><div><Check size={17} /><strong>{importRows.length} regras válidas encontradas</strong></div><span>Prévia das primeiras 5</span></div>
                  <RuleTable rules={importRows.slice(0, 5)} />
                  <button className="btn btn-primary full" disabled={saving} onClick={() => saveRules(importRows)}>
                    {saving ? <RefreshCw className="spin" size={16} /> : <Database size={16} />} Confirmar e gravar {importRows.length} regras
                  </button>
                </div>
              )}
            </>
          )}
          {tab === "manual" && (
            <div className="category-tax-form">
              <div className="category-identity">
                <div>
                  <strong>Identificação do tipo de produto</strong>
                  <p>Informe o NCM e o tipo de produto uma única vez. Depois acrescente quantos estados precisar.</p>
                </div>
                <label><span>NCM</span><input value={category.ncm} onChange={(event) => setCategory({ ...category, ncm: event.target.value })} placeholder="Ex.: 2009.61.00" /></label>
                <label><span>Tipo de produto</span><input value={category.description} onChange={(event) => setCategory({ ...category, description: event.target.value })} placeholder="Ex.: Suco de uva integral" /></label>
              </div>
              <div className="state-tax-list">
                {stateRules.map((rule, index) => (
                  <div className="state-tax-card" key={`${index}-${rule.scopeValue}`}>
                    <div className="state-tax-header">
                      <div><span>Estado {index + 1}</span><strong>Tributação por UF</strong></div>
                      {stateRules.length > 1 && <button className="trash-btn" onClick={() => setStateRules((current) => current.filter((_, itemIndex) => itemIndex !== index))} aria-label="Remover estado"><Trash2 size={16} /></button>}
                    </div>
                    <div className="state-tax-grid">
                      <label><span>Estado</span><select value={rule.scopeValue} onChange={(event) => updateStateRule(index, { scopeValue: event.target.value })}>{UFS.map((state) => <option key={state}>{state}</option>)}</select></label>
                      {([
                        ["ipi", "IPI"],
                        ["mva", "MVA"],
                        ["icmsOut", "ICMS saída"],
                        ["icmsIn", "ICMS entrada"],
                        ["fcp", "FCP"],
                        ["pisCofins", "PIS/COFINS"],
                      ] as const).map(([key, label]) => (
                        <PercentInput key={key} label={label} value={rule[key]} onChange={(value) => updateStateRule(index, { [key]: value })} />
                      ))}
                    </div>
                    <div className="extra-tax-editor">
                      <div className="extra-tax-title"><strong>Outros impostos</strong><button className="text-btn" onClick={() => updateStateRule(index, { extraTaxes: [...rule.extraTaxes, { name: "", rate: 0 }] })}><Plus size={14} /> Acrescentar imposto</button></div>
                      {rule.extraTaxes.length === 0 && <small>Nenhum imposto adicional. Use o botão para cadastrar DIFAL, taxa estadual ou outro tributo aplicável.</small>}
                      {rule.extraTaxes.map((extraTax, taxIndex) => (
                        <div className="extra-tax-row" key={taxIndex}>
                          <label><span>Nome do imposto</span><input value={extraTax.name} onChange={(event) => updateStateRule(index, { extraTaxes: rule.extraTaxes.map((item, itemIndex) => itemIndex === taxIndex ? { ...item, name: event.target.value } : item) })} placeholder="Ex.: DIFAL" /></label>
                          <PercentInput label="Percentual" value={extraTax.rate} onChange={(value) => updateStateRule(index, { extraTaxes: rule.extraTaxes.map((item, itemIndex) => itemIndex === taxIndex ? { ...item, rate: value } : item) })} />
                          <button className="trash-btn extra-trash" onClick={() => updateStateRule(index, { extraTaxes: rule.extraTaxes.filter((_, itemIndex) => itemIndex !== taxIndex) })} aria-label="Remover imposto"><Trash2 size={15} /></button>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
              <button className="btn btn-secondary add-state-btn" onClick={() => setStateRules((current) => [...current, emptyStateRule(UFS.find((state) => !current.some((rule) => rule.scopeValue === state)) ?? "SP")])}><Plus size={16} /> Acrescentar outro estado</button>
              <button className="btn btn-primary full" disabled={saving || !category.ncm || !category.description || stateRules.some((rule) => !rule.scopeValue)} onClick={() => saveRules(rulesToSave)}><Check size={16} /> Salvar tipo de produto e {stateRules.length} {stateRules.length === 1 ? "estado" : "estados"}</button>
            </div>
          )}
          {tab === "rules" && (
            <div className="rules-list">
              {notice && <div className="inline-note">{notice}</div>}
              {rules.length ? <RuleTable rules={rules} onDelete={deleteRule} onApply={applyRule} /> : <div className="empty-state"><Database size={28} /><strong>Nenhuma regra personalizada</strong><p>Importe uma planilha ou faça o primeiro cadastro manual.</p></div>}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function RuleTable({ rules, onDelete, onApply }: { rules: TaxRule[]; onDelete?: (id: string) => void; onApply?: (rule: TaxRule) => void }) {
  return (
    <div className="table-wrap">
      <table>
        <thead><tr><th>Escopo</th><th>Tipo de produto / NCM</th><th>IPI</th><th>MVA</th><th>ICMS S.</th><th>ICMS E.</th><th>FCP</th><th>PIS/COFINS</th>{(onDelete || onApply) && <th />}</tr></thead>
        <tbody>
          {rules.map((rule, index) => (
            <tr key={rule.id || `${rule.scope}-${rule.scopeValue}-${rule.ncm}-${index}`}>
              <td><strong>{rule.scopeValue}</strong><small>{rule.scope}</small></td>
              <td><strong>{rule.ncm ? `NCM ${rule.ncm}` : rule.productType}</strong>{rule.ncm && rule.productType && <small>{rule.productType}</small>}</td>
              <td>{pct(rule.ipi)}</td><td>{pct(rule.mva)}</td><td>{pct(rule.icmsOut)}</td><td>{pct(rule.icmsIn)}</td><td>{pct(rule.fcp)}</td><td>{pct(rule.pisCofins)}{rule.extraTaxes.length > 0 && <small>+ {rule.extraTaxes.map((item) => `${item.name} ${pct(item.rate)}`).join(" · ")}</small>}</td>
              {(onDelete || onApply) && <td><div className="rule-actions">{onApply && <button className="apply-rule-btn" onClick={() => onApply(rule)}><Check size={14} /> Aplicar</button>}{onDelete && <button className="trash-btn" onClick={() => onDelete(rule.id)} aria-label="Excluir regra"><Trash2 size={15} /></button>}</div></td>}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
