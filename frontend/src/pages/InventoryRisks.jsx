import React, { useState, useEffect } from 'react';
import {
  AlertTriangle,
  AlertCircle,
  CheckCircle2,
  Package,
  TrendingDown,
  Loader2,
  ArrowRight,
  ShieldAlert,
  Zap,
  TrendingUp,
  Search,
  Filter,
  History,
  MoreVertical,
  BrainCircuit,
  Circle,
  Truck
} from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import api from '../api/client';
import { useAnalysis } from '../context/analysisContext';

const LAST_ANALYSIS_STORAGE_KEY = 'ai-ops-last-analysis-snapshot';

const RISK_CONFIG = {
  OUT_OF_STOCK: { label: 'Out of Stock', className: 'badge-critical', icon: AlertCircle, color: '#ef4444', desc: 'Zero units remaining. Immediate revenue loss.' },
  LOW_STOCK: { label: 'Low Stock', className: 'badge-amber', icon: TrendingDown, color: '#f59e0b', desc: 'Running out soon (< 7 days left). Reorder now.' },
  DEADSTOCK: { label: 'Deadstock', className: 'badge-purple', icon: Package, color: '#6366f1', desc: 'Stock exists but zero sales. Stuck capital.' },
  OVERSTOCK: { label: 'Overstock', className: 'badge-purple', icon: Package, color: '#a855f7', desc: 'Excess inventory (> 30 days). Storage risk.' },
  HEALTHY: { label: 'Healthy', className: 'badge-emerald', icon: CheckCircle2, color: '#10b981', desc: 'Stock levels are optimal and safe.' },
};

const RISK_THEME = {
  OUT_OF_STOCK: {
    card: 'white-premium-card border-rose-500/40 border-l-[6px]',
    planWrap: 'border-rose-500/20 bg-rose-50/60',
    label: 'text-rose-900/70',
    valuePrimary: 'text-rose-900',
    valueSecondary: 'text-rose-900',
    valueTertiary: 'text-rose-900',
    tile: 'border-rose-500/10 bg-white shadow-sm',
  },
  LOW_STOCK: {
    card: 'white-premium-card border-amber-500/40 border-l-[6px]',
    planWrap: 'border-amber-500/20 bg-amber-50/60',
    label: 'text-amber-900/70',
    valuePrimary: 'text-amber-900',
    valueSecondary: 'text-amber-900',
    valueTertiary: 'text-amber-900',
    tile: 'border-amber-500/10 bg-white shadow-sm',
  },
  OVERSTOCK: {
    card: 'white-premium-card border-violet-500/40 border-l-[6px]',
    planWrap: 'border-violet-500/20 bg-violet-50/60',
    label: 'text-violet-900/70',
    valuePrimary: 'text-violet-900',
    valueSecondary: 'text-violet-900',
    valueTertiary: 'text-violet-900',
    tile: 'border-violet-500/10 bg-white shadow-sm',
  },
  DEADSTOCK: {
    card: 'white-premium-card border-indigo-500/40 border-l-[6px]',
    planWrap: 'border-indigo-500/20 bg-indigo-50/60',
    label: 'text-indigo-900/70',
    valuePrimary: 'text-indigo-900',
    valueSecondary: 'text-indigo-900',
    valueTertiary: 'text-indigo-900',
    tile: 'border-indigo-500/10 bg-white shadow-sm',
  },
  HEALTHY: {
    card: 'white-premium-card border-emerald-500/40 border-l-[6px]',
    planWrap: 'border-emerald-500/20 bg-emerald-50/60',
    label: 'text-emerald-900/70',
    valuePrimary: 'text-emerald-900',
    valueSecondary: 'text-emerald-900',
    valueTertiary: 'text-emerald-900',
    tile: 'border-emerald-500/10 bg-white shadow-sm',
  },
};

const FIELD_ALIASES = {
  ON_HAND: ['on_hand', 'onhand', 'stock', 'qty', 'quantity', 'available', 'inventory', 'balance', 'remaining', 'current_stock', 'current_quantity', 'qty_on_hand'],
  SALES: ['sales', 'sold', 'demand', 'usage', 'purchased', 'purchase', 'consumption', 'units_sold', 'quantity_sold', 'sales_qty', 'sold_qty', 'order_qty', 'ordered_qty', 'order_stock', 'order stock'],
  DATE: ['date', 'day', 'timestamp', 'order_date', 'sales_date', 'transaction_date', 'created_at'],
  PRODUCT: ['product', 'item', 'sku', 'product_name', 'product name', 'item_name', 'product_code', 'item_code'],
};

const PARTY_NAME_ALIASES = [
  'party_name', 'party name', 'customer_name', 'customer name', 'buyer_name', 'buyer name',
  'purchaser_name', 'purchaser name', 'sold_to_name', 'sold to name', 'account_name',
  'account name', 'client_name', 'client name', 'company', 'company_name', 'customer',
  'client', 'buyer', 'purchaser', 'sold_to', 'sold to', 'party', 'name'
];

const PARTY_ID_ALIASES = [
  'party_id', 'party id', 'party_code', 'party code', 'customer_id', 'customer id',
  'customer_code', 'customer code', 'account_id', 'account id', 'account_code',
  'account code', 'ledger_code', 'ledger code', 'customerid', 'partycode'
];

const parseDateValue = (value) => {
  if (!value) return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
};

const formatDateTime = (value) => {
  if (!(value instanceof Date) || Number.isNaN(value.getTime())) return 'INSUFFICIENT DATA';
  return value.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
};

const formatSqlDateTime = (value) => {
  if (!(value instanceof Date) || Number.isNaN(value.getTime())) return 'INSUFFICIENT DATA';
  const pad = (n) => String(n).padStart(2, '0');
  return `${value.getFullYear()}-${pad(value.getMonth() + 1)}-${pad(value.getDate())} ${pad(value.getHours())}:${pad(value.getMinutes())}:${pad(value.getSeconds())}`;
};

const normalizeText = (value) => String(value ?? '').trim();

const isPlaceholderText = (value) => {
  const text = normalizeText(value).toUpperCase();
  return !text || ['UNKNOWN', 'N/A', 'NA', '-', 'NONE', 'NULL', 'UNDEFINED'].includes(text);
};

const isIdLikePartyValue = (value) => {
  const text = normalizeText(value);
  if (!text) return false;
  if (/^\d+$/.test(text)) return true;
  return /^party\s*[-#:]*\s*\d+$/i.test(text);
};

const isMeaningfulPartyName = (value) => {
  const text = normalizeText(value);
  if (!text) return false;
  if (isPlaceholderText(text)) return false;
  if (isIdLikePartyValue(text)) return false;
  return true;
};

const pickBestPartyName = (...values) => {
  const best = values.find(isMeaningfulPartyName);
  if (best) return normalizeText(best);
  const fallback = values.map(normalizeText).find((text) => text && !isPlaceholderText(text));
  return fallback || null;
};

const formatPartyLabel = (value) => {
  const text = normalizeText(value);
  if (!text || isPlaceholderText(text)) return '';
  const match = text.match(/^party\s*[-#:]*\s*(\d+)$/i);
  if (match?.[1]) return `Party ${match[1]}`;
  if (/^\d+$/.test(text)) return `Party ${text}`;
  return text;
};

const cleanCategoryLabel = (categoryValue, productName, sku) => {
  const category = normalizeText(categoryValue);
  if (isPlaceholderText(category)) return null;
  const normalizedCategory = category.toUpperCase();
  const normalizedName = normalizeText(productName).toUpperCase();
  const normalizedSku = normalizeText(sku).toUpperCase();
  if (normalizedCategory === normalizedName || normalizedCategory === normalizedSku) return null;
  return category;
};

const formatUnitsValue = (value, { maxDecimals = 2 } = {}) => {
  if (value === null || value === undefined || value === '') return '-';
  const normalized = typeof value === 'string' ? value.replace(/,/g, '').trim() : value;
  const n = Number(normalized);
  if (n === null) return '-';
  if (!Number.isFinite(n)) return '-';
  if (Number.isInteger(n)) return String(n);
  return Number(n.toFixed(maxDecimals)).toString();
};

const InventoryRisks = () => {
  const { analysis: liveAnalysis, selectedUploadId } = useAnalysis();
  const [products, setProducts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [analysisReady, setAnalysisReady] = useState(false);
  const [analysisSnapshot, setAnalysisSnapshot] = useState(null);
  const [filter, setFilter] = useState('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [riskStats, setRiskStats] = useState({
    out_of_stock: 0,
    low_stock: 0,
    deadstock: 0,
    overstock: 0,
    healthy: 0
  });
  const [mappingError, setMappingError] = useState(null);
  const [selectedProduct, setSelectedProduct] = useState(null);
  const [remoteProductBuyers, setRemoteProductBuyers] = useState([]);
  const [remoteProductBuyersLoading, setRemoteProductBuyersLoading] = useState(false);

  useEffect(() => {
    fetchInventory();
  }, [liveAnalysis, selectedUploadId]);

  useEffect(() => {
    if (!selectedProduct?.prod) {
      setRemoteProductBuyers([]);
      setRemoteProductBuyersLoading(false);
      return;
    }

    let cancelled = false;
    const fetchBuyers = async () => {
      setRemoteProductBuyersLoading(true);
      try {
        const res = await api.get('/ingestion/product-buyers/', {
          params: {
            product_name: selectedProduct?.prod?.name || '',
            product_sku: selectedProduct?.prod?.sku || '',
          },
        });
        if (cancelled) return;
        const buyers = Array.isArray(res?.data?.buyers) ? res.data.buyers : [];
        setRemoteProductBuyers(buyers);
      } catch {
        if (!cancelled) setRemoteProductBuyers([]);
      } finally {
        if (!cancelled) setRemoteProductBuyersLoading(false);
      }
    };

    fetchBuyers();
    return () => {
      cancelled = true;
    };
  }, [selectedProduct, analysisSnapshot]);

  const normalizeRisk = (risk) => {
    if (risk === null || risk === undefined || risk === '') return 'UNKNOWN';
    if (risk === 'Out of Stock' || risk === 'OUT_OF_STOCK' || risk === 'OUT OF STOCK') return 'OUT_OF_STOCK';
    if (risk === 'Low Stock' || risk === 'UNDERSTOCK' || risk === 'Understock' || risk === 'LOW STOCK') return 'LOW_STOCK';
    if (risk === 'Not Selling' || risk === 'Deadstock' || risk === 'NOT_SELLING' || risk === 'DEADSTOCK') return 'DEADSTOCK';
    if (risk === 'Too Much Stock' || risk === 'TOO_MUCH' || risk === 'OVERSTOCK') return 'OVERSTOCK';
    if (risk === 'Healthy' || risk === 'Normal' || risk === 'OK') return 'HEALTHY';
    return risk || 'UNKNOWN';
  };

  const deriveRiskFromSignals = ({ normalizedRisk, onHand, dailyDemand, resolvedDays }) => {
    if (onHand !== null && onHand <= 0) return 'OUT_OF_STOCK';

    if (['OUT_OF_STOCK', 'LOW_STOCK', 'DEADSTOCK', 'OVERSTOCK'].includes(normalizedRisk)) {
      return normalizedRisk;
    }

    if (dailyDemand !== null && dailyDemand === 0 && onHand !== null && onHand > 0) {
      return 'DEADSTOCK';
    }

    if (typeof resolvedDays === 'number') {
      if (resolvedDays <= 7) return 'LOW_STOCK';
      if (resolvedDays > 120) return 'OVERSTOCK';
      return 'HEALTHY';
    }

    if (normalizedRisk === 'HEALTHY') return 'HEALTHY';
    return 'UNKNOWN';
  };

  const toFiniteNumber = (value) => {
    if (value === null || value === undefined || value === '') return null;
    const normalized = typeof value === 'string' ? value.replace(/,/g, '').trim() : value;
    const n = Number(normalized);
    return Number.isFinite(n) ? n : null;
  };

  const normalizeFieldName = (value) => String(value || '').toLowerCase().replace(/[^a-z0-9]/g, '');

  const resolveBestField = (row, aliases) => {
    const source = row && typeof row === 'object' ? row : {};
    let best = { key: null, confidence: 0 };
    const aliasNorm = aliases.map(normalizeFieldName);

    Object.keys(source).forEach((key) => {
      const normKey = normalizeFieldName(key);
      let score = 0;

      if (aliasNorm.includes(normKey)) {
        score = 1;
      } else if (aliasNorm.some((a) => normKey.startsWith(a) || normKey.endsWith(a))) {
        score = 0.9;
      } else if (aliasNorm.some((a) => normKey.includes(a) || a.includes(normKey))) {
        score = 0.82;
      }

      if (score > best.confidence) {
        best = { key, confidence: score };
      }
    });

    return best;
  };

  const getFieldByAliases = (row, aliases) => {
    const source = row && typeof row === 'object' ? row : {};
    const normalizedMap = Object.keys(source).reduce((acc, key) => {
      acc[normalizeFieldName(key)] = source[key];
      return acc;
    }, {});

    for (const alias of aliases) {
      const hit = normalizedMap[normalizeFieldName(alias)];
      if (hit !== null && hit !== undefined && hit !== '') {
        return hit;
      }
    }
    return null;
  };

  const getPartyNameFromRow = (row) => {
    const candidates = PARTY_NAME_ALIASES.map((alias) => getFieldByAliases(row, [alias]));
    return pickBestPartyName(...candidates);
  };

  const getPartyIdFromRow = (row) => {
    const direct = getFieldByAliases(row, PARTY_ID_ALIASES);
    if (!isPlaceholderText(direct)) return normalizeText(direct);
    const partyFallback = getFieldByAliases(row, ['party']);
    return isIdLikePartyValue(partyFallback) ? normalizeText(partyFallback) : null;
  };

  const getNumberByAliases = (row, aliases) => toFiniteNumber(getFieldByAliases(row, aliases));
  const getStringByAliases = (row, aliases, fallback = null) => {
    const hit = getFieldByAliases(row, aliases);
    if (hit === null || hit === undefined || hit === '') return fallback;
    return String(hit);
  };

  const getFieldByResolvedKey = (row, resolvedKey) => {
    if (!resolvedKey || !row || typeof row !== 'object') return null;
    const normalizedTarget = normalizeFieldName(resolvedKey);
    const hitKey = Object.keys(row).find((k) => normalizeFieldName(k) === normalizedTarget);
    return hitKey ? row[hitKey] : null;
  };

  const resolveBestFieldAcrossRows = (rows, aliases, valueType = 'number') => {
    const keyStats = new Map();

    rows.forEach((row) => {
      Object.keys(row || {}).forEach((key) => {
        if (!keyStats.has(key)) {
          keyStats.set(key, { present: 0, valid: 0 });
        }
        const stat = keyStats.get(key);
        stat.present += 1;
        const raw = row[key];
        const parsed = valueType === 'date' ? parseDateValue(raw) : (valueType === 'string' ? String(raw || '').trim() : toFiniteNumber(raw));
        const isValid = valueType === 'date'
          ? parsed !== null
          : (valueType === 'string' ? parsed.length > 0 : parsed !== null);
        if (isValid) stat.valid += 1;
      });
    });

    let best = { key: null, confidence: 0 };
    const aliasNorm = aliases.map(normalizeFieldName);

    keyStats.forEach((stat, key) => {
      const normKey = normalizeFieldName(key);
      const semanticScore = aliasNorm.includes(normKey)
        ? 1
        : (aliasNorm.some((a) => normKey.includes(a) || a.includes(normKey)) ? 0.85 : 0);
      if (semanticScore === 0) return;
      const qualityScore = stat.present > 0 ? (stat.valid / stat.present) : 0;
      const score = semanticScore * 0.7 + qualityScore * 0.3;
      if (score > best.confidence) {
        best = { key, confidence: score };
      }
    });

    return best;
  };

  const dateToDayKey = (dateObj) => {
    if (!(dateObj instanceof Date) || Number.isNaN(dateObj.getTime())) return null;
    const y = dateObj.getFullYear();
    const m = String(dateObj.getMonth() + 1).padStart(2, '0');
    const d = String(dateObj.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  };

  const fetchInventory = async () => {
    try {
      setLoading(true);
      setMappingError(null);

      let analysisPayload = liveAnalysis || null;
      if (!analysisPayload) {
        try {
          const raw = localStorage.getItem(LAST_ANALYSIS_STORAGE_KEY);
          if (raw) {
            const parsed = JSON.parse(raw);
            analysisPayload = parsed?.analysis ?? parsed?.payload?.analysis ?? parsed;
          }
        } catch {
          analysisPayload = null;
        }
      }

      if (!analysisPayload && selectedUploadId) {
        try {
          const res = await api.get(`/ingestion/upload-analysis/${selectedUploadId}/`);
          analysisPayload = res?.data?.analysis || null;
        } catch {
          analysisPayload = null;
        }
      }

      if (!analysisPayload) {
        try {
          const res = await api.get('/ingestion/latest-analysis/');
          analysisPayload = res?.data?.analysis || null;
        } catch {
          analysisPayload = null;
        }
      }

      setAnalysisSnapshot(analysisPayload || null);

      if (analysisPayload?.products?.length) {
        const analysisProducts = analysisPayload.products;
        const onHandField = resolveBestFieldAcrossRows(analysisProducts, FIELD_ALIASES.ON_HAND, 'number');
        const salesField = resolveBestFieldAcrossRows(analysisProducts, FIELD_ALIASES.SALES, 'number');
        const dateField = resolveBestFieldAcrossRows(analysisProducts, FIELD_ALIASES.DATE, 'date');
        const productField = resolveBestFieldAcrossRows(analysisProducts, FIELD_ALIASES.PRODUCT, 'string');

        const mappingScore = (onHandField.key ? 40 : 0) + (salesField.key ? 40 : 0) + (dateField.key ? 20 : 0);

        if (!onHandField.key) {
          setProducts([]);
          setAnalysisReady(false);
          setMappingError('FIELD MAPPING ERROR: ON_HAND field not found');
          return;
        }

        if (mappingScore < 60) {
          setProducts([]);
          setAnalysisReady(false);
          setMappingError(`FIELD MAPPING ERROR: confidence score ${mappingScore} (< 60)`);
          return;
        }

        const hasAnalysisModeData = analysisProducts.some((row) => {
          const riskVal = getStringByAliases(row, ['risk', 'stock_risk', 'health_status', 'prediction', 'ai_status_label'], null);
          const daysVal = getNumberByAliases(row, ['days_to_stockout', 'days_of_inventory', 'days_to_stock', 'doi', 'stockout_days']);
          const demandVal = getNumberByAliases(row, ['daily_demand', 'demand_rate', 'sales_velocity', 'avg_daily_sales', 'avg_sales']);
          const salesVal = getNumberByAliases(row, [...FIELD_ALIASES.SALES, 'order_stock', 'order stock']);
          return Boolean(riskVal) || daysVal !== null || demandVal !== null || salesVal !== null;
        });

        if (hasAnalysisModeData) {
          const mappedAnalysisCards = analysisProducts.map((row, idx) => {
            const onHand = getNumberByAliases(row, [...FIELD_ALIASES.ON_HAND, 'current_quantity', 'qty_on_hand']);
            const explicitDemand = getNumberByAliases(row, ['daily_demand', 'demand_rate', 'sales_velocity', 'avg_daily_sales', 'average_daily_sales', 'avg_sales']);
            const salesQuantity = getNumberByAliases(row, [...FIELD_ALIASES.SALES, 'order_stock', 'order stock', 'sales_qty', 'sold_qty']);
            const dailyDemand = explicitDemand ?? salesQuantity;
            const directDays = getNumberByAliases(row, ['days_to_stockout', 'days_of_inventory', 'days_to_stock', 'doi', 'stockout_days']);
            const computedDays = (onHand !== null && dailyDemand !== null && dailyDemand > 0)
              ? (onHand / dailyDemand)
              : null;
            const resolvedDays = computedDays ?? directDays;
            const normalizedRisk = normalizeRisk(getStringByAliases(row, ['risk', 'stock_risk', 'health_status', 'prediction', 'ai_status_label'], null));
            const derivedRisk = deriveRiskFromSignals({ normalizedRisk, onHand, dailyDemand, resolvedDays });
            const productName = getStringByAliases(row, ['product_name', 'product name', 'name', 'item_name', 'product'], null)
              || getStringByAliases(row, ['sku', 'product_sku', 'item_code', 'product_code', 'code'], null)
              || `Product-${idx + 1}`;

            let healthStatus = 'UNKNOWN';
            if (derivedRisk && derivedRisk !== 'UNKNOWN') {
              healthStatus = derivedRisk === 'OUT_OF_STOCK' ? 'CRITICAL'
                : (derivedRisk === 'LOW_STOCK' ? 'LOW STOCK'
                  : (derivedRisk === 'DEADSTOCK' ? 'DEADSTOCK'
                    : (derivedRisk === 'OVERSTOCK' ? 'OVERSTOCK' : 'HEALTHY')));
            } else if (typeof resolvedDays === 'number') {
              healthStatus = resolvedDays > 7 ? 'HEALTHY' : (resolvedDays >= 3 ? 'LOW STOCK' : 'CRITICAL');
            }

            const predicted7 = dailyDemand !== null ? (dailyDemand * 7) : null;
            const reorderPoint = getNumberByAliases(row, ['reorder_point', 'reorder', 'reorder_level', 'min_stock', 'minimum_stock']);
            let orderQty = 0;
            if (reorderPoint !== null && onHand !== null && onHand <= reorderPoint) {
              const targetStock = reorderPoint + (predicted7 || 0);
              orderQty = Math.max(targetStock - onHand, predicted7 || 0);
            } else if (predicted7 !== null && onHand !== null) {
              orderQty = Math.max(predicted7 - onHand, 0);
            }

            const stockoutDT = typeof resolvedDays === 'number'
              ? formatSqlDateTime(new Date(Date.now() + (resolvedDays * 24 * 60 * 60 * 1000)))
              : null;

            return {
              id: idx + 1,
              sku: getStringByAliases(row, ['sku', 'product_sku', 'item_code', 'product_code', 'code'], null) || productName,
              name: productName,
              category: cleanCategoryLabel(
                getStringByAliases(row, ['category', 'product_category', 'group', 'segment', 'product_group', 'classification'], null),
                productName,
                getStringByAliases(row, ['sku', 'product_sku', 'item_code', 'product_code', 'code'], null) || productName,
              ),
              on_hand: onHand,
              reorder: getNumberByAliases(row, ['reorder_point', 'reorder', 'reorder_level', 'min_stock', 'minimum_stock']),
              daily_demand: dailyDemand,
              predicted_7_day_demand: predicted7,
              customer_purchased: dailyDemand,
              customer_purchased_basis: explicitDemand !== null ? 'DAILY_DEMAND' : (salesQuantity !== null ? 'SALES_PER_RECORD' : 'INSUFFICIENT_DATA'),
              sales_total: null,
              days_window: null,
              record_date: parseDateValue(getFieldByAliases(row, FIELD_ALIASES.DATE)),
              sales_missing: dailyDemand === null,
              max: 0,
              risk: derivedRisk,
              days_to_stock: resolvedDays,
              stockout_datetime: stockoutDT,
              order_quantity: orderQty,
              health_status: healthStatus,
              confidence_score: row.confidence_score ?? mappingScore,
              status: onHand === null ? 'INSUFFICIENT DATA' : 'SUCCESS',
              // Rich AI Intelligence Fields (Crucial for Customer Logic)
              top_customers: row.top_customers || [],
              metrics_intel: row.metrics_intel || null,
              reason: row.reason || null,
              recommended_action: row.recommended_action || null,
              action_plan: row.action_plan || null,
            };
          }).filter((item) => item.on_hand !== null);

          if (mappedAnalysisCards.length === 0) {
            setProducts([]);
            setAnalysisReady(false);
            setMappingError('INSUFFICIENT DATA: No valid analysis rows for cards');
            return;
          }

          setProducts(mappedAnalysisCards);

          const stats = mappedAnalysisCards.reduce((acc, p) => {
            const r = normalizeRisk(p.risk);
            if (r === 'OUT_OF_STOCK') acc.out_of_stock += 1;
            else if (r === 'LOW_STOCK') acc.low_stock += 1;
            else if (r === 'DEADSTOCK') acc.deadstock += 1;
            else if (r === 'OVERSTOCK') acc.overstock += 1;
            else acc.healthy += 1;
            return acc;
          }, { out_of_stock: 0, low_stock: 0, deadstock: 0, overstock: 0, healthy: 0 });

          setRiskStats(stats);
          setAnalysisReady(true);
          return;
        }

        const normalizedRows = analysisProducts.map((row, idx) => {
          const productRaw = getFieldByResolvedKey(row, productField.key);
          const productName = String(productRaw || '').trim() || `Product-${idx + 1}`;
          const sku = getStringByAliases(row, ['sku', 'product_sku', 'item_code', 'product_code', 'code'], null) || productName;
          return {
            idx,
            productKey: normalizeFieldName(productName),
            name: productName,
            sku,
            category: cleanCategoryLabel(
              getStringByAliases(row, ['category', 'product_category', 'group', 'segment', 'product_group', 'classification'], null),
              productName,
              sku,
            ),
            onHand: toFiniteNumber(getFieldByResolvedKey(row, onHandField.key)),
            sales: salesField.key ? toFiniteNumber(getFieldByResolvedKey(row, salesField.key)) : null,
            date: dateField.key ? parseDateValue(getFieldByResolvedKey(row, dateField.key)) : null,
            normalizedRisk: normalizeRisk(getStringByAliases(row, ['risk', 'stock_risk', 'health_status', 'prediction', 'ai_status_label'], null)),
            reorder: getNumberByAliases(row, ['reorder_point', 'reorder', 'reorder_level', 'min_stock', 'minimum_stock']),
            // AI Intelligence Fields
            top_customers: row.top_customers || [],
            metrics_intel: row.metrics_intel || null,
            reason: row.reason || null,
            recommended_action: row.recommended_action || null,
            action_plan: row.action_plan || null,
          };
        });

        const grouped = normalizedRows.reduce((acc, row) => {
          if (!acc[row.productKey]) acc[row.productKey] = [];
          acc[row.productKey].push(row);
          return acc;
        }, {});

        const mappedFromAnalysis = Object.values(grouped).map((groupRows, idx) => {
          const validRows = groupRows.filter((r) => r.onHand !== null || r.sales !== null || r.date !== null);
          const salesRows = validRows.filter((r) => r.sales !== null && r.date !== null);
          const sortedRows = [...validRows].sort((a, b) => {
            if (a.date && b.date) return a.date - b.date;
            if (a.date) return -1;
            if (b.date) return 1;
            return a.idx - b.idx;
          });
          const latestRow = [...sortedRows].reverse().find((r) => r.onHand !== null) || sortedRows[sortedRows.length - 1] || groupRows[0];
          const rowWithTopCustomers = [...sortedRows].reverse().find((r) => Array.isArray(r.top_customers) && r.top_customers.length > 0) || latestRow;
          const rowWithMetricsIntel = [...sortedRows].reverse().find((r) => r.metrics_intel && typeof r.metrics_intel === 'object') || latestRow;

          const totalSales = salesRows.reduce((sum, r) => sum + (r.sales || 0), 0);
          const distinctDays = new Set(salesRows.map((r) => dateToDayKey(r.date)).filter(Boolean));
          const totalDays = distinctDays.size;
          const directDailyDemandRows = validRows
            .map((r) => toFiniteNumber(getFieldByAliases(analysisProducts[r.idx], ['daily_demand', 'demand_rate', 'sales_velocity', 'avg_daily_sales', 'average_daily_sales', 'avg_sales'])))
            .filter((v) => v !== null);
          const directDailyDemand = directDailyDemandRows.length > 0
            ? (directDailyDemandRows.reduce((s, v) => s + v, 0) / directDailyDemandRows.length)
            : null;
          const dailyDemand = totalDays > 0 ? (totalSales / totalDays) : directDailyDemand;

          const dailyMap = new Map();
          salesRows.forEach((r) => {
            const dayKey = dateToDayKey(r.date);
            if (!dayKey) return;
            dailyMap.set(dayKey, (dailyMap.get(dayKey) || 0) + (r.sales || 0));
          });
          const last7DayTotals = [...dailyMap.entries()]
            .sort((a, b) => new Date(a[0]) - new Date(b[0]))
            .slice(-7)
            .map(([, v]) => v);
          const movingAvg = last7DayTotals.length > 0
            ? (last7DayTotals.reduce((s, v) => s + v, 0) / last7DayTotals.length)
            : null;
          const predicted7DayDemand = movingAvg !== null ? (movingAvg * 7) : null;

          const onHand = latestRow?.onHand ?? null;
          const daysToStock = onHand !== null && dailyDemand !== null
            ? (dailyDemand === 0 ? 'NO DEMAND' : (onHand / dailyDemand))
            : null;
          const derivedRisk = deriveRiskFromSignals({
            normalizedRisk: latestRow?.normalizedRisk,
            onHand,
            dailyDemand,
            resolvedDays: typeof daysToStock === 'number' ? daysToStock : null,
          });
          const healthStatus = derivedRisk === 'OUT_OF_STOCK'
            ? 'CRITICAL'
            : (derivedRisk === 'LOW_STOCK'
              ? 'LOW STOCK'
              : (derivedRisk === 'DEADSTOCK'
                ? 'DEADSTOCK'
                : (derivedRisk === 'OVERSTOCK'
                  ? 'OVERSTOCK'
                  : (dailyDemand === 0 ? 'HEALTHY' : 'INSUFFICIENT DATA'))));
          const orderQuantity = (onHand !== null && predicted7DayDemand !== null)
            ? Math.max(predicted7DayDemand - onHand, 0)
            : 'NOT DEFINED';
          const stockoutDateTime = typeof daysToStock === 'number'
            ? formatSqlDateTime(new Date(Date.now() + (daysToStock * 24 * 60 * 60 * 1000)))
            : (daysToStock === 'NO DEMAND' ? 'NO DEMAND' : 'INSUFFICIENT DATA');
          const productStatus = (onHand === null || dailyDemand === null)
            ? 'INSUFFICIENT DATA'
            : 'SUCCESS';

          return {
            id: idx + 1,
            sku: latestRow?.sku || `P-${idx + 1}`,
            name: latestRow?.name || 'Data not available',
            category: cleanCategoryLabel(latestRow?.category, latestRow?.name, latestRow?.sku),
            on_hand: onHand,
            reorder: latestRow?.reorder ?? null,
            daily_demand: dailyDemand,
            predicted_7_day_demand: predicted7DayDemand ?? 'INSUFFICIENT DATA',
            customer_purchased: dailyDemand,
            customer_purchased_basis: dailyDemand !== null ? 'DAILY_DEMAND' : 'INSUFFICIENT_DATA',
            sales_total: totalSales,
            days_window: totalDays || null,
            record_date: latestRow?.date || null,
            sales_missing: salesField.key ? (dailyDemand === null) : true,
            max: 0,
            risk: derivedRisk,
            days_to_stock: daysToStock,
            stockout_datetime: stockoutDateTime,
            order_quantity: orderQuantity,
            health_status: healthStatus,
            confidence_score: latestRow?.confidence_score ?? mappingScore,
            status: productStatus,
            // Preserve AI Intelligence from original backend row if present
            top_customers: rowWithTopCustomers?.top_customers || [],
            metrics_intel: rowWithMetricsIntel?.metrics_intel || null,
            reason: latestRow?.reason || null,
            recommended_action: latestRow?.recommended_action || null,
            action_plan: latestRow?.action_plan || null,
          };
        });

        const cleanedProducts = mappedFromAnalysis.filter((item) => item.on_hand !== null);

        if (cleanedProducts.length === 0) {
          setProducts([]);
          setAnalysisReady(false);
          setMappingError('INSUFFICIENT DATA: No valid rows after cleaning');
          return;
        }

        setProducts(cleanedProducts);
        const stats = cleanedProducts.reduce((acc, p) => {
          const r = normalizeRisk(p.risk);
          if (r === 'OUT_OF_STOCK') acc.out_of_stock += 1;
          else if (r === 'LOW_STOCK') acc.low_stock += 1;
          else if (r === 'DEADSTOCK') acc.deadstock += 1;
          else if (r === 'OVERSTOCK') acc.overstock += 1;
          else acc.healthy += 1;
          return acc;
        }, { out_of_stock: 0, low_stock: 0, deadstock: 0, overstock: 0, healthy: 0 });
        setRiskStats(stats);
        setAnalysisReady(true);
        return;
      }

      setProducts([]);
      setRiskStats({
        out_of_stock: 0,
        low_stock: 0,
        deadstock: 0,
        overstock: 0,
        healthy: 0
      });
      setAnalysisReady(false);
      setMappingError(null);
    } catch (err) {
      console.error('Failed to fetch inventory:', err);
      setProducts([]);
      setAnalysisReady(false);
      setMappingError(null);
    } finally {
      setLoading(false);
    }
  };

  const filtered = products.filter(r => {
    const matchesFilter = filter === 'ALL' || r.risk === filter;
    const matchesSearch = r.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      r.sku.toLowerCase().includes(searchQuery.toLowerCase());
    return matchesFilter && matchesSearch;
  });

  const getProductMetrics = (prod) => {
    if (prod.status === 'FIELD MAPPING ERROR') {
      return {
        daysToStockout: 'INSUFFICIENT DATA',
        healthStatus: 'INSUFFICIENT DATA',
        orderQuantity: 'NOT DEFINED',
        recommendation: 'INSUFFICIENT DATA',
        stockoutDateTime: 'INSUFFICIENT DATA',
        predicted7DayDemand: 'INSUFFICIENT DATA',
      };
    }

    if (prod.status === 'SUCCESS' && prod.health_status) {
      const hs = prod.health_status;
      const normalizedRisk = normalizeRisk(prod.risk);

      if (normalizedRisk === 'OVERSTOCK' || hs === 'OVERSTOCK') {
        return {
          daysToStockout: 'NOT APPLICABLE',
          healthStatus: 'OVERSTOCK',
          orderQuantity: 0,
          recommendation: 'Pause procurement and clear excess inventory',
          stockoutDateTime: 'NOT APPLICABLE',
          predicted7DayDemand: prod.predicted_7_day_demand ?? 'INSUFFICIENT DATA',
        };
      }

      if (normalizedRisk === 'DEADSTOCK' || hs === 'DEADSTOCK') {
        return {
          daysToStockout: 'NOT APPLICABLE',
          healthStatus: 'DEADSTOCK',
          orderQuantity: 0,
          recommendation: 'Stop buying and run liquidation campaign',
          stockoutDateTime: 'NOT APPLICABLE',
          predicted7DayDemand: prod.predicted_7_day_demand ?? 'INSUFFICIENT DATA',
        };
      }

      const recommendation = hs === 'CRITICAL'
        ? 'Reorder immediately'
        : (hs === 'LOW STOCK' ? 'Plan replenishment this week' : 'No immediate action needed');

      const numericOrder = toFiniteNumber(prod.order_quantity);
      return {
        daysToStockout: prod.days_to_stock,
        healthStatus: hs,
        orderQuantity: numericOrder !== null ? Math.max(Math.ceil(numericOrder), 0) : 'INSUFFICIENT DATA',
        recommendation,
        stockoutDateTime: prod.stockout_datetime ?? 'INSUFFICIENT DATA',
        predicted7DayDemand: prod.predicted_7_day_demand ?? 'INSUFFICIENT DATA',
      };
    }

    const onHand = toFiniteNumber(prod.on_hand);
    const dailyDemand = toFiniteNumber(prod.daily_demand);
    const predicted7 = toFiniteNumber(prod.predicted_7_day_demand);

    if (onHand === null) {
      return {
        daysToStockout: 'INSUFFICIENT DATA',
        healthStatus: 'INSUFFICIENT DATA',
        orderQuantity: 'INSUFFICIENT DATA',
        recommendation: 'INSUFFICIENT DATA',
        stockoutDateTime: 'INSUFFICIENT DATA',
        predicted7DayDemand: 'INSUFFICIENT DATA',
      };
    }

    if (dailyDemand === null) {
      return {
        daysToStockout: 'INSUFFICIENT DATA',
        healthStatus: 'INSUFFICIENT DATA',
        orderQuantity: 'INSUFFICIENT DATA',
        recommendation: 'INSUFFICIENT DATA',
        stockoutDateTime: 'INSUFFICIENT DATA',
        predicted7DayDemand: 'INSUFFICIENT DATA',
      };
    }

    if (dailyDemand === 0) {
      return {
        daysToStockout: 'NO DEMAND',
        healthStatus: 'HEALTHY',
        orderQuantity: 0,
        recommendation: 'No action needed',
        stockoutDateTime: 'NO DEMAND',
        predicted7DayDemand: 0,
      };
    }

    const daysToStockout = onHand / dailyDemand;
    const healthStatus = daysToStockout > 7 ? 'HEALTHY' : (daysToStockout >= 3 ? 'LOW STOCK' : 'CRITICAL');
    const predicted7DayDemand = predicted7 !== null ? predicted7 : (dailyDemand * 7);
    const orderQuantity = Math.max(Math.ceil(predicted7DayDemand - onHand), 0);

    const stockoutDate = new Date(Date.now() + (daysToStockout * 24 * 60 * 60 * 1000));

    const recommendation = healthStatus === 'CRITICAL'
      ? 'Reorder immediately'
      : (healthStatus === 'LOW STOCK'
        ? 'Monitor weekly'
        : 'No action needed');

    return {
      daysToStockout,
      healthStatus,
      orderQuantity,
      recommendation,
      stockoutDateTime: formatDateTime(stockoutDate),
      predicted7DayDemand,
    };
  };

  const getActionPlan = (prod) => {
    const metrics = getProductMetrics(prod);
    const daysText = typeof metrics.daysToStockout === 'number'
      ? metrics.daysToStockout.toFixed(2)
      : metrics.daysToStockout;
    const orderText = typeof metrics.orderQuantity === 'number'
      ? `${formatUnitsValue(metrics.orderQuantity, { maxDecimals: 0 })} units`
      : metrics.orderQuantity;

    const line2Label = (metrics.healthStatus === 'OVERSTOCK' || metrics.healthStatus === 'DEADSTOCK')
      ? 'Procurement Quantity'
      : 'Order Quantity';

    const demandText = toFiniteNumber(prod.daily_demand) !== null
      ? `${formatUnitsValue(prod.daily_demand)} units/day`
      : 'INSUFFICIENT DATA';

    return {
      summary: `Current status: ${metrics.healthStatus}. Daily demand: ${demandText}. Days to stockout: ${daysText}. Recommendation: ${metrics.recommendation}.`,
      line1Label: 'Health Status',
      line1Value: metrics.healthStatus,
      line2Label,
      line2Value: orderText,
      line3Label: 'Stockout Date & Time',
      line3Value: metrics.stockoutDateTime,
    };
  };

  const compactDisplay = (value) => {
    const text = String(value ?? '').trim().toUpperCase();
    return text === 'INSUFFICIENT DATA' ? '-' : value;
  };

  const normalizeCustomerKey = (value) => normalizeFieldName(value);

  const buildCustomerIdentityLookup = (analysisPayload) => {
    const analysis = analysisPayload?.analysis || analysisPayload || {};
    const byId = new Map();

    const register = (id, name) => {
      const normalizedId = normalizeCustomerKey(id);
      const normalizedName = String(name || '').trim();
      if (!normalizedId || !normalizedName) return;
      if (normalizedName.toUpperCase() === 'UNKNOWN') return;
      byId.set(normalizedId, normalizedName);
    };

    const customers = Array.isArray(analysis?.customers) ? analysis.customers : [];
    customers.forEach((cust) => {
      const name = pickBestPartyName(
        cust?.party_name,
        cust?.customer_name,
        cust?.name,
        cust?.company,
        cust?.party,
        cust?.buyer_name,
        cust?.customer
      );
      register(cust?.customer_id, name);
      register(cust?.party_id, name);
      register(cust?.party_code, name);
    });

    const customerAnalysis = Array.isArray(analysis?.customer_analysis)
      ? analysis.customer_analysis
      : (Array.isArray(analysis?.customer_analysis?.customers) ? analysis.customer_analysis.customers : []);
    customerAnalysis.forEach((cust) => {
      const name = pickBestPartyName(
        cust?.party_name,
        cust?.customer_name,
        cust?.name,
        cust?.company,
        cust?.party,
        cust?.buyer_name,
        cust?.customer
      );
      register(cust?.customer_id, name);
      register(cust?.party_id, name);
      register(cust?.party_code, name);
      register(cust?.customer, name);
    });

    const previews = Array.isArray(analysis?.metadata?.sheet_previews) ? analysis.metadata.sheet_previews : [];
    previews.forEach((sheet) => {
      const rows = Array.isArray(sheet?.rows) ? sheet.rows : [];
      rows.forEach((row) => {
        const rowName = getPartyNameFromRow(row);
        const rowId = getPartyIdFromRow(row);
        register(rowId, rowName);
      });
    });

    return { byId };
  };

  const resolveCustomerDisplayName = (customer = {}, lookup = null) => {
    const explicitName = pickBestPartyName(
      customer?.party_name,
      customer?.customer_name,
      customer?.name,
      customer?.company,
      customer?.party,
      customer?.buyer_name,
      customer?.customer
    );
    if (explicitName) return explicitName;

    const primaryIds = [
      customer?.base_customer_id,
      customer?.customer_id,
      customer?.party_id,
      customer?.party_code,
      customer?.customer_code,
    ].filter(Boolean);

    for (const id of primaryIds) {
      const normalizedId = normalizeCustomerKey(id);
      if (!normalizedId) continue;
      const found = lookup?.byId?.get(normalizedId);
      if (found) return found;

      const withoutSuffix = normalizedId.replace(/_[0-9]{8,}$/i, '');
      if (withoutSuffix && withoutSuffix !== normalizedId) {
        const foundBase = lookup?.byId?.get(withoutSuffix);
        if (foundBase) return foundBase;
      }
    }

    return formatPartyLabel(customer?.base_customer_id || customer?.customer_id || '');
  };

  const pickMaxNumber = (...values) => {
    const candidates = values
      .map((v) => toFiniteNumber(v))
      .filter((v) => v !== null);
    if (candidates.length === 0) return 0;
    return Math.max(...candidates);
  };

  const deriveRiskLevel = (intensityLevel) => {
    const raw = String(intensityLevel || '').toUpperCase();
    if (raw.includes('NOT_PURCHASED') || raw.includes('MAJOR_DROP') || raw.includes('LIYA_HI_NAHI') || raw.includes('BAHUT_KAM')) {
      return 'High';
    }
    if (raw.includes('MINOR_DROP') || raw.includes('MIXED') || raw.includes('THODA_KAM') || raw.includes('WATCH')) {
      return 'Medium';
    }
    return 'Low';
  };

  const deriveTrendTag = (intensityLevel) => {
    const raw = String(intensityLevel || '').toUpperCase();
    if (raw.includes('DROP') || raw.includes('NOT_PURCHASED') || raw.includes('LIYA_HI_NAHI') || raw.includes('BAHUT_KAM')) {
      return 'Drop';
    }
    if (raw.includes('GROW') || raw.includes('NEW')) {
      return 'Increasing';
    }
    return 'Stable';
  };

  const hasSharedToken = (left, right) => {
    const leftTokens = String(left || '')
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((t) => t.length >= 3);
    const rightTokenSet = new Set(
      String(right || '')
        .toLowerCase()
        .split(/[^a-z0-9]+/)
        .filter((t) => t.length >= 3)
    );
    return leftTokens.some((token) => rightTokenSet.has(token));
  };

  const isLikelySameProduct = (left, right) => {
    const leftRaw = String(left || '').trim();
    const rightRaw = String(right || '').trim();
    if (!leftRaw || !rightRaw) return false;

    const leftKey = normalizeFieldName(leftRaw);
    const rightKey = normalizeFieldName(rightRaw);
    if (!leftKey || !rightKey) return false;

    if (leftKey === rightKey) return true;
    if (leftKey.includes(rightKey) || rightKey.includes(leftKey)) return true;
    return hasSharedToken(leftRaw, rightRaw);
  };

  const buildCustomersFromBreakdown = (analysisPayload, product) => {
    const analysis = analysisPayload?.analysis || analysisPayload;
    const customers = Array.isArray(analysis?.customers) ? analysis.customers : [];
    if (!customers.length || !product) return [];

    const lookup = buildCustomerIdentityLookup(analysisPayload);

    const productKeys = [
      product?.name,
      product?.sku,
      product?.product,
      product?.product_name,
      product?.item_name,
      product?.code,
    ].filter(Boolean);

    if (productKeys.length === 0) return [];

    const rows = [];
    customers.forEach((cust) => {
      const breakdown = Array.isArray(cust?.product_breakdown) ? cust.product_breakdown : [];
      breakdown.forEach((item) => {
        const itemIdentity = [
          item?.product_name,
          item?.product,
          item?.name,
          item?.sku,
          item?.product_code,
        ].filter(Boolean);

        const matched = itemIdentity.some((candidate) => productKeys.some((key) => isLikelySameProduct(candidate, key)));
        if (!matched) return;

        const intensitySource = item?.intensity_level || cust?.intensity_level;
        const lastOrder = item?.curr_last_date && item.curr_last_date !== '-'
          ? item.curr_last_date
          : (item?.prev_last_date && item.prev_last_date !== '-' ? item.prev_last_date : (cust?.last_order_date || null));

        const resolvedName = resolveCustomerDisplayName(cust, lookup) || 'Unknown Client';
        const resolvedCompany = !isPlaceholderText(cust?.company)
          ? cust.company
          : (resolvedName || 'Direct Buyer Partner');

        rows.push({
          customer_id: cust?.customer_id || cust?.party_id || cust?.party_code || resolvedName || null,
          name: resolvedName,
          company: resolvedCompany,
          total_purchased: pickMaxNumber(item?.current_qty, item?.current_month, item?.current_qty, item?.current, item?.prev_qty, item?.previous_month),
          last_order: lastOrder,
          next_expected: cust?.predicted_next_order || cust?.next_expected || null,
          risk_level: deriveRiskLevel(intensitySource),
          trend_tag: deriveTrendTag(intensitySource),
          email: cust?.email || null,
          phone: cust?.phone || null,
          address: cust?.address || null,
        });
      });
    });

    return rows;
  };

  const buildCustomersFromTopCustomers = (product, analysisPayload) => {
    const lookup = buildCustomerIdentityLookup(analysisPayload);
    const topCustomers = Array.isArray(product?.top_customers)
      ? product.top_customers
      : (Array.isArray(product?.customer_breakdown)
        ? product.customer_breakdown
        : (Array.isArray(product?.buyers) ? product.buyers : []));
    return topCustomers.map((cust, idx) => {
      const trendTag = String(cust?.trend_tag || '').trim();
      const inferredRisk = trendTag.includes('Drop') ? 'High' : (trendTag.includes('Mixed') ? 'Medium' : 'Low');
      const resolvedName = resolveCustomerDisplayName(cust, lookup) || `Customer-${idx + 1}`;
      const resolvedCompany = !isPlaceholderText(cust?.company) ? cust.company : resolvedName || 'Direct Buyer Partner';
      return {
        customer_id: cust?.base_customer_id || cust?.customer_id || cust?.party_id || cust?.party_code || resolvedName || `CUST-${idx + 1}`,
        name: resolvedName,
        company: resolvedCompany,
        total_purchased: pickMaxNumber(cust?.total_purchased, cust?.total_purchase),
        last_order: cust?.last_order || cust?.last_order_date || null,
        next_expected: cust?.next_expected || null,
        risk_level: cust?.risk_level || inferredRisk,
        trend_tag: trendTag || (cust?.risk_level === 'High' ? 'Drop' : 'Stable'),
        email: cust?.email || null,
        phone: cust?.phone || null,
        address: cust?.address || null,
      };
    });
  };

  const buildCustomersFromMetricsIntel = (product) => {
    const intel = product?.metrics_intel;
    if (!intel || typeof intel !== 'object') return [];

    const topBuyerName = String(intel?.top_buyer_name || '').trim();
    const topBuyerQty = pickMaxNumber(intel?.top_buyer_qty, intel?.top_buyer_quantity, intel?.top_customer_qty);
    const activeCount = pickMaxNumber(intel?.active_customers_count, intel?.buyers_count, intel?.customer_count);

    if (!topBuyerName && topBuyerQty <= 0 && activeCount <= 0) return [];

    return [{
      customer_id: topBuyerName || 'MARKET-AGGREGATE',
      name: topBuyerName || 'Market Aggregate Buyer',
      company: 'AI Product Intelligence',
      total_purchased: topBuyerQty > 0 ? topBuyerQty : activeCount,
      last_order: null,
      next_expected: null,
      risk_level: 'Low',
      trend_tag: 'Stable',
      email: null,
      phone: null,
      address: null,
    }];
  };

  const buildCustomersFromProductsUniverse = (analysisPayload, product) => {
    const analysis = analysisPayload?.analysis || analysisPayload || {};
    const productList = Array.isArray(analysis?.products)
      ? analysis.products
      : (Array.isArray(analysis?.products_analysis) ? analysis.products_analysis : []);
    if (!Array.isArray(productList) || productList.length === 0 || !product) return [];

    const lookup = buildCustomerIdentityLookup(analysisPayload);
    const targetCandidates = [
      product?.name,
      product?.sku,
      product?.product,
      product?.product_name,
      product?.item_name,
      product?.code,
    ].filter(Boolean);
    if (targetCandidates.length === 0) return [];

    const matchedRows = productList.filter((row) => {
      const rowCandidates = [
        row?.name,
        row?.sku,
        row?.product,
        row?.product_name,
        row?.item_name,
        row?.code,
      ].filter(Boolean);
      return rowCandidates.some((rowKey) => targetCandidates.some((target) => isLikelySameProduct(rowKey, target)));
    });

    if (matchedRows.length === 0) return [];

    const rows = [];
    matchedRows.forEach((matched) => {
      const topCustomers = Array.isArray(matched?.top_customers)
        ? matched.top_customers
        : (Array.isArray(matched?.customer_breakdown)
          ? matched.customer_breakdown
          : (Array.isArray(matched?.buyers) ? matched.buyers : []));

      topCustomers.forEach((cust, idx) => {
        const trendTag = String(cust?.trend_tag || '').trim();
        const inferredRisk = trendTag.includes('Drop') ? 'High' : (trendTag.includes('Mixed') ? 'Medium' : 'Low');
        const resolvedName = resolveCustomerDisplayName(cust, lookup) || `Customer-${idx + 1}`;
        const resolvedCompany = !isPlaceholderText(cust?.company) ? cust.company : resolvedName || 'Direct Buyer Partner';
        rows.push({
          customer_id: cust?.base_customer_id || cust?.customer_id || cust?.party_id || cust?.party_code || resolvedName || `CUST-${idx + 1}`,
          name: resolvedName,
          company: resolvedCompany,
          total_purchased: pickMaxNumber(cust?.total_purchased, cust?.total_purchase),
          last_order: cust?.last_order || cust?.last_order_date || null,
          next_expected: cust?.next_expected || null,
          risk_level: cust?.risk_level || inferredRisk,
          trend_tag: trendTag || (cust?.risk_level === 'High' ? 'Drop' : 'Stable'),
          email: cust?.email || null,
          phone: cust?.phone || null,
          address: cust?.address || null,
        });
      });
    });

    return rows;
  };

  const buildCustomersFromCustomerAnalysisFallback = (analysisPayload) => {
    const analysis = analysisPayload?.analysis || analysisPayload || {};
    const customerAnalysis = Array.isArray(analysis?.customer_analysis)
      ? analysis.customer_analysis
      : (Array.isArray(analysis?.customer_analysis?.customers) ? analysis.customer_analysis.customers : []);
    if (!Array.isArray(customerAnalysis) || customerAnalysis.length === 0) return [];

    return customerAnalysis
      .map((cust, idx) => {
        const resolvedName = pickBestPartyName(
          cust?.party_name,
          cust?.customer_name,
          cust?.name,
          cust?.company,
          cust?.customer,
          cust?.party,
        );
        if (!resolvedName) return null;

        const rawLevel = String(cust?.intensity_level || '').toUpperCase();
        const inferredRisk = rawLevel.includes('DROP') || rawLevel.includes('NOT_PURCHASED') || rawLevel.includes('BAHUT_KAM')
          ? 'High'
          : (rawLevel.includes('THODA_KAM') || rawLevel.includes('MIXED') ? 'Medium' : 'Low');
        const inferredTrend = rawLevel.includes('GROW') || rawLevel.includes('NEW')
          ? 'Increasing'
          : (rawLevel.includes('DROP') || rawLevel.includes('NOT_PURCHASED') ? 'Drop' : 'Stable');

        return {
          customer_id: cust?.customer_id || cust?.party_id || cust?.party_code || `ANL-${idx + 1}`,
          name: resolvedName,
          company: !isPlaceholderText(cust?.company) ? cust.company : resolvedName,
          total_purchased: pickMaxNumber(cust?.total_purchase, cust?.amount, cust?.current_month_qty),
          last_order: cust?.last_order_date || cust?.last_purchase_date || null,
          next_expected: cust?.next_expected || null,
          risk_level: inferredRisk,
          trend_tag: `${inferredTrend} (Estimated)`,
          email: cust?.email || null,
          phone: cust?.phone || null,
          address: cust?.address || null,
        };
      })
      .filter(Boolean)
      .sort((a, b) => pickMaxNumber(b?.total_purchased) - pickMaxNumber(a?.total_purchased))
      .slice(0, 8);
  };

  const buildCustomersFromGlobalCustomersFallback = (analysisPayload) => {
    const analysis = analysisPayload?.analysis || analysisPayload || {};
    const customers = Array.isArray(analysis?.customers) ? analysis.customers : [];
    if (!Array.isArray(customers) || customers.length === 0) return [];

    return customers
      .map((cust, idx) => {
        const name = pickBestPartyName(
          cust?.party_name,
          cust?.customer_name,
          cust?.name,
          cust?.company,
          cust?.party,
          cust?.customer,
        );
        if (!name) return null;

        const level = String(cust?.intensity_level || '').toUpperCase();
        const riskLevel = level.includes('DROP') || level.includes('NOT_PURCHASED') || level.includes('BAHUT_KAM')
          ? 'High'
          : (level.includes('THODA_KAM') || level.includes('MIXED') ? 'Medium' : 'Low');
        const trendTag = level.includes('GROW') || level.includes('NEW')
          ? 'Increasing (Estimated)'
          : (level.includes('DROP') || level.includes('NOT_PURCHASED') ? 'Drop (Estimated)' : 'Stable (Estimated)');

        return {
          customer_id: cust?.customer_id || cust?.party_id || cust?.party_code || `GLOBAL-${idx + 1}`,
          name,
          company: !isPlaceholderText(cust?.company) ? cust.company : name,
          total_purchased: pickMaxNumber(cust?.total_purchase, cust?.current_month_qty, cust?.amount),
          last_order: cust?.last_order_date || cust?.last_purchase_date || null,
          next_expected: cust?.next_expected || null,
          risk_level: riskLevel,
          trend_tag: trendTag,
          email: cust?.email || null,
          phone: cust?.phone || null,
          address: cust?.address || null,
        };
      })
      .filter(Boolean)
      .sort((a, b) => pickMaxNumber(b?.total_purchased) - pickMaxNumber(a?.total_purchased))
      .slice(0, 8);
  };

  const buildCustomersFromRemoteBuyers = (rows = []) => {
    if (!Array.isArray(rows) || rows.length === 0) return [];
    return rows
      .map((cust, idx) => ({
        customer_id: cust?.customer_id || cust?.name || `REMOTE-${idx + 1}`,
        name: pickBestPartyName(cust?.party_name, cust?.customer_name, cust?.name, cust?.company, cust?.party, cust?.customer) || `Customer-${idx + 1}`,
        company: !isPlaceholderText(cust?.company) ? cust.company : (cust?.name || 'Direct Buyer Partner'),
        total_purchased: pickMaxNumber(cust?.total_purchased, cust?.total_purchase),
        last_order: cust?.last_order || cust?.last_order_date || null,
        next_expected: cust?.next_expected || null,
        risk_level: cust?.risk_level || 'Low',
        trend_tag: cust?.trend_tag || 'Derived From API',
        email: cust?.email || null,
        phone: cust?.phone || null,
        address: cust?.address || null,
      }))
      .filter((c) => String(c?.name || '').trim().length > 0);
  };

  const mergeCustomerLists = (primary = [], secondary = []) => {
    const byKey = new Map();

    const addEntry = (entry) => {
      const key = normalizeCustomerKey(entry?.customer_id || entry?.name || entry?.company || '');
      if (!key) return;

      const existing = byKey.get(key);
      if (!existing) {
        byKey.set(key, {
          ...entry,
          risk_level: entry?.risk_level || 'Low',
          trend_tag: entry?.trend_tag || 'Stable',
        });
        return;
      }

      const merged = {
        ...existing,
        ...entry,
        name: existing.name || entry.name,
        company: existing.company || entry.company,
        last_order: existing.last_order || entry.last_order,
        next_expected: existing.next_expected || entry.next_expected,
        risk_level: existing.risk_level || entry.risk_level || 'Low',
        trend_tag: existing.trend_tag || entry.trend_tag || 'Stable',
        total_purchased: pickMaxNumber(existing.total_purchased, entry.total_purchased),
      };

      byKey.set(key, merged);
    };

    primary.forEach(addEntry);
    secondary.forEach(addEntry);

    return Array.from(byKey.values()).sort((a, b) => pickMaxNumber(b.total_purchased) - pickMaxNumber(a.total_purchased));
  };

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center p-32 gap-6 bg-[var(--bg-accent)] rounded-[3rem] border border-[var(--border-subtle)]">
        <div className="relative">
          <div className="w-16 h-16 border-4 border-emerald-500/10 border-t-emerald-500 rounded-full animate-spin" />
          <BrainCircuit className="absolute inset-0 m-auto text-emerald-500 animate-pulse" size={24} />
        </div>
        <p className="text-xs font-semibold tracking-wide text-emerald-500">Processing Data...</p>
      </div>
    );
  }

  return (
    <div className="space-y-8 pb-20">
      {mappingError && (
        <div className="rounded-2xl border border-rose-400/40 bg-rose-500/10 px-4 py-3 text-sm font-semibold text-rose-300">
          {mappingError}
        </div>
      )}
      <div className="flex items-center justify-between mb-12">
        <div className="flex items-center gap-4">
          <div className="w-14 h-14 rounded-2xl bg-emerald-500/10 flex items-center justify-center border border-emerald-500/20 shadow-xl shadow-emerald-500/10">
            <ShieldAlert className="text-emerald-500" size={32} />
          </div>
          <div>
            <div className="flex items-center gap-3">
              <h1 className="text-4xl font-black tracking-tighter text-white">Stock Alerts</h1>
              <div className="px-3 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/20 flex items-center gap-2">
                <div className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                <span className="text-[9px] font-black text-emerald-500 uppercase tracking-widest">Live</span>
              </div>
            </div>
            <p className="text-slate-500 text-sm font-medium mt-1">We are checking your stock risks.</p>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-4 gap-6">
        {[
          { label: 'Out of Stock', count: riskStats.out_of_stock, icon: AlertCircle, color: '#ef4444', gradient: 'from-rose-500/20 to-transparent' },
          { label: 'Low Stock', count: riskStats.low_stock, icon: TrendingDown, color: '#f59e0b', gradient: 'from-amber-500/20 to-transparent' },
          { label: 'Deadstock', count: riskStats.deadstock, icon: Package, color: '#6366f1', gradient: 'from-indigo-500/20 to-transparent' },
          { label: 'Overstock', count: riskStats.overstock, icon: Package, color: '#a855f7', gradient: 'from-purple-500/20 to-transparent' },
        ].map((s, i) => (
          <motion.div
            key={i}
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: i * 0.1 }}
            className="relative overflow-hidden bg-white border border-emerald-500/10 p-8 rounded-[2.5rem] group hover:border-emerald-500/30 transition-all shadow-xl"
          >
            <div className={`absolute -right-12 -bottom-12 w-48 h-48 bg-gradient-to-br ${s.gradient} blur-3xl opacity-30 group-hover:opacity-50 transition-opacity`} />
            <div className="relative z-10 flex items-start justify-between">
              <div>
                <p className="text-[10px] font-bold uppercase tracking-widest text-slate-400 mb-2">{s.label}</p>
                <h3 className="text-5xl font-bold text-slate-900 leading-none">{s.count}</h3>
              </div>
              <s.icon size={32} style={{ color: s.color }} strokeWidth={2.5} />
            </div>
          </motion.div>
        ))}
      </div>

      {analysisReady ? (
        <>
          <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 pb-2">
            <div className="flex items-center gap-2 p-1.5 bg-[var(--bg-sidebar)] rounded-2xl border border-[var(--border-subtle)] w-fit">
              {['ALL', 'OUT_OF_STOCK', 'LOW_STOCK', 'DEADSTOCK', 'OVERSTOCK', 'HEALTHY'].map(f => (
                <button
                  key={f}
                  className={`px-4 py-2 rounded-xl text-[10px] font-bold uppercase tracking-widest transition-all ${filter === f
                    ? 'bg-emerald-500 text-slate-950 shadow-lg shadow-emerald-500/20'
                    : 'text-[var(--text-muted)] hover:text-emerald-500 hover:bg-emerald-500/5'
                    }`}
                  onClick={() => setFilter(f)}
                >
                  {f.replace(/_/g, ' ')}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-3">
              <div className="relative group">
                <Search className="absolute left-4 top-1/2 -translate-y-1/2 text-[var(--text-muted)] group-focus-within:text-emerald-500 transition-colors" size={14} />
                <input
                  type="text"
                  placeholder="Search SKU or Product..."
                  value={searchQuery}
                  onChange={e => setSearchQuery(e.target.value)}
                  className="bg-[var(--bg-card)] border border-[var(--border-subtle)] rounded-2xl pl-10 pr-6 py-2.5 text-xs text-[var(--text-main)] focus:outline-none focus:border-emerald-500/30 transition-all w-full sm:w-72"
                />
              </div>
              <button className="p-2.5 rounded-xl bg-[var(--bg-accent)] border border-[var(--border-subtle)] text-[var(--text-muted)] hover:text-[var(--text-main)] transition-colors">
                <History size={18} />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 xl:grid-cols-2 gap-3.5">
            <AnimatePresence mode="popLayout">
              {filtered.map((prod) => {
                const metrics = getProductMetrics(prod);
                const riskFromStatus = metrics.healthStatus === 'CRITICAL'
                  ? 'OUT_OF_STOCK'
                  : (metrics.healthStatus === 'LOW STOCK' ? 'LOW_STOCK' : (metrics.healthStatus === 'HEALTHY' ? 'HEALTHY' : prod.risk));
                const config = RISK_CONFIG[riskFromStatus] || RISK_CONFIG.HEALTHY;
                const tone = RISK_THEME[riskFromStatus] || RISK_THEME.HEALTHY;
                const actionPlan = getActionPlan(prod);
                const hasSafetyPoint = Number(prod.reorder || 0) > 0;
                const metricGrid = hasSafetyPoint ? 'grid-cols-2 md:grid-cols-3' : 'grid-cols-2';
                const velocityQty = toFiniteNumber(prod.daily_demand);
                const hasVelocityData = velocityQty !== null;
                const velocityColor = hasVelocityData ? 'text-emerald-300' : 'text-slate-400';
                const velocityHelperText = hasVelocityData
                  ? 'Average daily sales velocity.'
                  : '-';
                const displaySku = !isPlaceholderText(prod.sku) ? normalizeText(prod.sku) : null;
                const displayCategory = cleanCategoryLabel(prod.category, prod.name, prod.sku);
                const productMeta = displaySku && displayCategory
                  ? `${displaySku} • ${displayCategory}`
                  : (displaySku || displayCategory || 'Product metadata not available');
                return (
                  <motion.div
                    key={prod.id}
                    layout
                    initial={{ opacity: 0, scale: 0.98 }}
                    animate={{ opacity: 1, scale: 1 }}
                    exit={{ opacity: 0, scale: 0.98 }}
                    className={`border rounded-[1.25rem] p-4 transition-all group overflow-hidden relative shadow-sm ${tone.card}`}
                  >
                    <div className="absolute top-0 right-0 w-[400px] h-full bg-gradient-to-l from-white/[0.02] to-transparent pointer-events-none" />
                    <div className="relative z-10 flex flex-col h-full">
                      <div className="flex items-start justify-between mb-4">
                        <div className="flex items-center gap-4">
                          <div className="w-10 h-10 rounded-lg bg-[var(--bg-accent)] border border-[var(--border-subtle)] flex items-center justify-center text-[var(--text-muted)] group-hover:border-emerald-500/20 group-hover:text-emerald-500 transition-all duration-500 shadow-inner">
                            <Package size={20} strokeWidth={1.5} />
                          </div>
                          <div>
                            <h4 className="text-3xl font-bold text-slate-900 leading-none mb-1">{prod.name}</h4>
                            <span className="text-[10px] font-bold text-slate-500 uppercase tracking-widest">{productMeta}</span>
                          </div>
                        </div>
                        <div className={`px-4 py-2 rounded-xl border flex items-center gap-2 ${config.className}`}>
                          <config.icon size={14} />
                          <span className="text-[9px] font-bold uppercase tracking-widest">{config.label}</span>
                        </div>
                      </div>

                      <div className={`grid ${metricGrid} gap-4 mb-4`}>
                        <div>
                          <span className="block text-[9px] font-bold text-slate-600 uppercase tracking-widest mb-1">On Hand</span>
                          {toFiniteNumber(prod.on_hand) === null ? (
                            <span className="text-sm font-bold text-slate-400">-</span>
                          ) : (
                            <span className="text-lg font-bold text-slate-900">{formatUnitsValue(prod.on_hand)} <span className="text-[10px] text-slate-500">UNITS</span></span>
                          )}
                        </div>
                        {hasSafetyPoint && (
                          <div>
                            <span className="block text-[9px] font-bold text-slate-600 uppercase tracking-widest mb-1">Safety Point</span>
                            <span className="text-lg font-bold text-[var(--text-main)]">{prod.reorder}</span>
                            <p className="text-[10px] text-[var(--text-muted)] mt-1">Minimum buffer to prevent stockout.</p>
                          </div>
                        )}
                        {prod.metrics_intel ? (
                          <div className="flex flex-col justify-center">
                            <div className="flex items-center justify-between mb-1.5">
                              <span className="inline-flex items-center gap-1 text-[9px] font-bold text-slate-500 uppercase tracking-widest"><span className="w-1.5 h-1.5 rounded-full bg-emerald-500 inline-block"></span> Market Demand</span>
                              <div className={`px-1.5 py-0.5 rounded text-[8px] font-black tracking-tighter uppercase border ${prod.metrics_intel.analytical_accuracy > 85 ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20' :
                                (prod.metrics_intel.analytical_accuracy > 60 ? 'bg-amber-500/10 text-amber-400 border-amber-500/20' : 'bg-rose-500/10 text-rose-400 border-rose-500/20')
                                }`}>
                                Accuracy: {prod.metrics_intel.analytical_accuracy}%
                              </div>
                            </div>
                            <div className="text-[10px] font-bold text-slate-700 mt-0.5">Total: <span className="text-slate-900 text-xs block xl:inline">{prod.metrics_intel.total_demand_all_customers} Units</span></div>
                            <div className="text-[10px] font-bold text-slate-700">Buyers: <span className="text-slate-900 block xl:inline">{prod.metrics_intel.active_customers_count} Active</span></div>
                            <div className="text-[10px] font-bold text-slate-600 truncate mt-0.5" title={prod.metrics_intel.top_buyer_name}>Top: <span className="text-emerald-600 block xl:inline">{prod.metrics_intel.top_buyer_name} ({prod.metrics_intel.top_buyer_qty}u)</span></div>
                          </div>
                        ) : (
                          <div>
                            <span className="block text-[9px] font-bold text-slate-600 uppercase tracking-widest mb-1">Sales Velocity</span>
                            {hasVelocityData ? (
                              <span className={`text-lg font-bold ${velocityColor}`}>
                                {parseFloat(velocityQty.toFixed(1))}
                                <span className="text-[10px] text-slate-500"> UNITS/DAY</span>
                              </span>
                            ) : (
                              <span className="text-sm font-bold text-slate-400">-</span>
                            )}
                            <p className="text-[10px] text-[var(--text-muted)] mt-1">{compactDisplay(velocityHelperText)}</p>
                          </div>
                        )}
                      </div>

                      <div className={`mb-3 rounded-xl border p-2.5 ${tone.planWrap}`}>
                        <p className={`text-[10px] font-black uppercase tracking-widest mb-2 ${tone.label}`}>What To Do Next</p>
                        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                          <div className={`rounded-xl border p-2.5 ${tone.tile}`}>
                            <p className={`text-[9px] font-black uppercase tracking-widest mb-1 ${tone.label}`}>{actionPlan.line1Label}</p>
                            <p className={`text-sm font-bold ${tone.valuePrimary}`}>{compactDisplay(actionPlan.line1Value)}</p>
                          </div>
                          <div className={`rounded-xl border p-2.5 ${tone.tile}`}>
                            <p className={`text-[9px] font-black uppercase tracking-widest mb-1 ${tone.label}`}>{actionPlan.line2Label}</p>
                            <p className={`text-sm font-bold ${tone.valueSecondary}`}>{compactDisplay(actionPlan.line2Value)}</p>
                          </div>
                          <div className={`rounded-xl border p-2.5 ${tone.tile}`}>
                            <p className={`text-[9px] font-black uppercase tracking-widest mb-1 ${tone.label}`}>{actionPlan.line3Label}</p>
                            <p className={`text-sm font-bold ${tone.valueTertiary}`}>{compactDisplay(actionPlan.line3Value)}</p>
                          </div>
                        </div>
                      </div>

                      <div className="mt-auto space-y-2 pt-3.5 border-t border-white/5">
                        <div className="flex items-center justify-between gap-1">
                          <button
                            onClick={() => setSelectedProduct({ prod, actionPlan })}
                            className="flex-1 py-2 rounded-lg bg-slate-50 border border-slate-100 text-[9px] font-bold uppercase tracking-widest text-slate-500 hover:text-emerald-600 hover:bg-emerald-50 hover:border-emerald-100 transition-all flex items-center justify-center gap-2">
                            View Details
                          </button>
                          <button className={`flex-[1.5] py-2 rounded-lg shadow-sm transition-all flex items-center justify-center gap-2 text-[9px] font-black uppercase tracking-widest ${riskFromStatus === 'OUT_OF_STOCK' || riskFromStatus === 'LOW_STOCK'
                            ? 'bg-rose-500 text-slate-950 shadow-rose-500/10'
                            : 'bg-emerald-500 text-slate-950 shadow-emerald-500/10'
                            }`}>
                            {riskFromStatus === 'OUT_OF_STOCK' ? 'Order Now' : (riskFromStatus === 'LOW_STOCK' ? 'Restock Now' : 'Adjust Supply')}
                            <ArrowRight size={14} />
                          </button>
                        </div>
                      </div>
                    </div>
                  </motion.div>
                );
              })}
            </AnimatePresence>
          </div>

          {filtered.length === 0 && (
            <div className="rounded-3xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-8 text-center text-sm text-[var(--text-muted)]">
              No products match the selected filter or search.
            </div>
          )}
        </>
      ) : (
        <div className="rounded-[2.5rem] border border-[var(--border-subtle)] bg-[var(--bg-card)] p-8 text-center text-sm text-[var(--text-muted)]">
          Product cards will appear after analysis is completed.
        </div>
      )}
      <AnimatePresence>
        {selectedProduct && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center p-4"
            onClick={() => setSelectedProduct(null)}
          >
            <motion.div
              initial={{ scale: 0.95, opacity: 0, y: 20 }}
              animate={{ scale: 1, opacity: 1, y: 0 }}
              exit={{ scale: 0.95, opacity: 0, y: 20 }}
              onClick={(e) => e.stopPropagation()}
              style={{
                background: '#ffffff',
                border: '1px solid #10b981',
                boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.25), 0 0 15px rgba(16, 185, 129, 0.05)'
              }}
              className="w-full max-w-lg rounded-[2rem] overflow-hidden relative"
            >
              {/* Removed background gradient for simplicity */}

              <div className="p-5 border-b border-emerald-100 flex items-center justify-between" style={{ background: '#f0fdf4' }}>
                <div className="flex items-center gap-4">
                  <div className="w-10 h-10 rounded-lg flex items-center justify-center text-emerald-600 font-bold text-lg" style={{ background: 'white', border: '1px solid #10b981' }}>
                    <History size={20} />
                  </div>
                  <div>
                    <h2 className="text-lg font-bold text-slate-900 leading-tight">Customer Delivery Schedule</h2>
                    <p className="text-xs font-semibold text-emerald-600 uppercase tracking-widest mt-1">
                      {selectedProduct.prod.name} ({selectedProduct.prod.sku})
                    </p>
                  </div>
                </div>
                <button
                  onClick={() => setSelectedProduct(null)}
                  className="w-8 h-8 rounded-full flex items-center justify-center text-slate-400 hover:text-rose-400 transition-all" style={{ background: 'rgba(255,255,255,0.06)', border: '1px solid rgba(255,255,255,0.1)' }}
                >
                  ✕
                </button>
              </div>

              <div className="p-5 grid grid-cols-1 gap-4 max-h-[60vh] overflow-y-auto" style={{ background: 'transparent' }}>
                <div className="mb-2">
                </div>

                {(() => {
                  const displayCustomers = mergeCustomerLists(
                    buildCustomersFromRemoteBuyers(remoteProductBuyers),
                    mergeCustomerLists(
                      buildCustomersFromBreakdown(analysisSnapshot, selectedProduct?.prod),
                      mergeCustomerLists(
                        buildCustomersFromTopCustomers(selectedProduct?.prod, analysisSnapshot),
                        mergeCustomerLists(
                          buildCustomersFromProductsUniverse(analysisSnapshot, selectedProduct?.prod),
                          mergeCustomerLists(
                            buildCustomersFromMetricsIntel(selectedProduct?.prod),
                            mergeCustomerLists(
                              buildCustomersFromCustomerAnalysisFallback(analysisSnapshot),
                              buildCustomersFromGlobalCustomersFallback(analysisSnapshot)
                            )
                          )
                        )
                      )
                    )
                  );

                  if (remoteProductBuyersLoading && displayCustomers.length === 0) {
                    return (
                      <div className="flex flex-col items-center justify-center p-8 rounded-xl text-center opacity-80 mt-4" style={{ background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.08)' }}>
                        <div className="w-10 h-10 rounded-full flex items-center justify-center mb-3" style={{ background: 'rgba(52,211,153,0.12)' }}>
                          <Loader2 className="text-emerald-400 animate-spin" size={20} />
                        </div>
                        <h4 className="text-sm font-bold text-white mb-1">Loading Buyer Mapping</h4>
                        <p className="text-xs text-slate-400 max-w-[300px]">
                          Fetching product-to-party mapping from uploaded sheet data.
                        </p>
                      </div>
                    );
                  }

                  if (displayCustomers.length === 0) {
                    return (
                      <div className="flex flex-col items-center justify-center p-8 rounded-xl text-center opacity-80 mt-4" style={{ background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.08)' }}>
                        <div className="w-10 h-10 rounded-full flex items-center justify-center mb-3" style={{ background: 'rgba(52,211,153,0.12)' }}>
                          <CheckCircle2 className="text-emerald-400" size={20} />
                        </div>
                        <h4 className="text-sm font-bold text-white mb-1">AI Intelligence Pending Run</h4>
                        <p className="text-xs text-slate-400 max-w-[300px]">
                          Please run the <b>AI Pipeline Sync</b> to execute absolute matrix computation. Then this view will strictly map the specific buyers for {selectedProduct?.prod?.name}.
                        </p>
                      </div>
                    );
                  }
                  return displayCustomers.map((cust, i) => (
                    <div key={cust.customer_id || i} className="flex flex-col p-4 rounded-xl gap-4 group transition-all" style={{ background: '#f8fafc', border: '1px solid #e2e8f0' }}>
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-4">
                          <div className="w-10 h-10 rounded-lg flex items-center justify-center" style={{ background: 'white', border: '1px solid #10b981' }}>
                            <span className="text-lg font-bold text-emerald-600">{cust.name?.charAt(0) || 'C'}</span>
                          </div>
                          <div>
                            <h4 className="text-base font-bold text-slate-900 leading-tight uppercase tracking-tight">{cust.name || 'Unknown Client'}</h4>
                            <p className="text-[10px] font-bold text-emerald-700 uppercase tracking-widest mt-1 flex items-center gap-2">
                              <span className="w-1 h-3 bg-emerald-500 rounded-full"></span>
                              {cust.company || 'Direct Buyer Partner'}
                            </p>
                          </div>
                        </div>
                        <div className="flex flex-col items-end gap-1">
                          <div className={`px-2 py-1 rounded text-[9px] font-bold tracking-widest uppercase border ${cust.risk_level === 'Low' ? 'bg-emerald-50 text-emerald-700 border-emerald-200' :
                            (cust.risk_level === 'Medium' ? 'bg-amber-50 text-amber-700 border-amber-200' : 'bg-rose-50 text-rose-700 border-rose-200')
                            }`}>
                            {cust.risk_level} PROFILE
                          </div>
                          <span className="text-[9px] font-bold text-slate-400 uppercase tracking-tighter">AI AGENT VERIFIED</span>
                        </div>
                      </div>

                      <div className="grid grid-cols-2 md:grid-cols-3 gap-4 p-4 rounded-2xl bg-white border border-slate-100 shadow-sm relative overflow-hidden">
                        <div className="absolute top-0 right-0 w-24 h-24 bg-emerald-500/5 blur-3xl -mr-12 -mt-12 rounded-full"></div>

                        <div className="border-r border-slate-100 pr-4">
                          <span className="block text-[11px] font-bold text-slate-500 mb-1">Total Unit</span>
                          <span className="text-lg font-bold text-slate-900 leading-none">{cust.total_purchased || 0} <span className="text-[10px] text-slate-400 font-bold">U</span></span>
                        </div>

                        <div className="border-r border-slate-100 pr-4">
                          <span className="block text-[11px] font-bold text-slate-500 mb-1">Last Order</span>
                          <span className="text-sm font-bold text-slate-600">{cust.last_order || 'Unknown'}</span>
                        </div>

                        <div className="pl-2">
                          <span className="block text-[11px] font-bold text-emerald-700 mb-1">Delivery Date</span>
                          <div className="flex items-center gap-2">
                            <div className="w-2 h-2 rounded-full bg-emerald-500"></div>
                            <span className="text-sm font-bold text-slate-900">
                              {cust.next_expected || 'Not Scheduled'}
                            </span>
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center justify-between pt-1">
                        <div className="flex items-center gap-3">
                          <div className="px-3 py-1 rounded-full bg-slate-50 border border-slate-200 flex items-center gap-2">
                            <BrainCircuit size={10} className="text-slate-400" />
                            <span className={`text-[10px] font-bold ${cust.trend_tag?.includes('Drop') ? 'text-rose-500' : (cust.trend_tag?.includes('Increasing') ? 'text-emerald-600' : 'text-slate-500')
                              }`}>
                              Trend: {cust.trend_tag}
                            </span>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 text-slate-400 font-bold text-[10px] px-3 py-1.5 rounded-lg border border-slate-100 bg-slate-50">
                          <Truck size={12} />
                          Auto-Schedule
                        </div>
                      </div>
                    </div>
                  ));
                })()}
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};

export default InventoryRisks;
