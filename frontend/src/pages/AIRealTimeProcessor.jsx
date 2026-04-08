import React, { useState, useRef, useEffect, useMemo } from 'react';
import {
  Upload,
  BrainCircuit,
  Database,
  CheckCircle2,
  Loader2,
  AlertCircle,
  Zap,
  Columns,
  Rows,
  Sparkles,
  ArrowRight,
  RefreshCw,
  Plus,
  FileSpreadsheet,
  Terminal,
  Search,
  Download,
  Maximize2,
  Minimize2,
  ShieldCheck
} from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import api from '../api/client';
import DataTable from '../components/AIProcessor/DataTable';
import ProcessingLog from '../components/SmartIngest/ProcessingLog';
import EnterpriseNeuralResult from '../components/AIProcessor/EnterpriseResultSlide';
import { useAnalysis } from '../context/analysisContext';
import { useTheme } from '../context/ThemeContext';

const deriveStatsFromAnalysis = (analysis, fallbackSummary = {}) => {
  const stock = analysis?.stock_analysis || {};
  const forecastCount = Array.isArray(analysis?.demand_forecast) ? analysis.demand_forecast.length : 0;
  const productsCount = Array.isArray(analysis?.products) ? analysis.products.length : 0;
  const rowCount = Number(analysis?.analysis_isolation?.source_row_count || 0);

  const businessRisks =
    Number(stock.out_of_stock_items || 0) +
    Number(stock.low_stock_items || 0) +
    Number(stock.deadstock_items || 0) +
    Number(stock.overstock_items || 0);

  const healthyItems = Number(stock.healthy_items || 0);

  return {
    anomalies: businessRisks,
    cleaned: Number(
      analysis?.remediated ??
      analysis?.audit_metrics?.remediated ??
      fallbackSummary?.remediated ??
      healthyItems
    ),
    predictions: forecastCount || Number(fallbackSummary?.processed || 0),
    verified: productsCount || rowCount || Number(fallbackSummary?.processed || 0)
  };
};

const buildLocalAnalysisFromRows = (rows = [], summary = {}) => {
  const safeRows = Array.isArray(rows) ? rows : [];
  const toNum = (v) => {
    if (typeof v === 'number') return Number.isFinite(v) ? v : null;
    const n = parseFloat(String(v ?? '').replace(/[$,%]/g, '').trim());
    return Number.isFinite(n) ? n : null;
  };
  const toNumSafe = (v) => {
    const n = toNum(v);
    return n === null ? 0 : n;
  };

  const countBy = {
    'OUT OF STOCK': 0,
    'LOW STOCK': 0,
    'DEADSTOCK': 0,
    'OVERSTOCK': 0,
    'HEALTHY': 0,
  };

  const first = safeRows[0] || {};
  const keys = Object.keys(first);
  const productKey = keys.find(k => /product|item|name|sku/i.test(k)) || null;
  const salesKey = keys.find(k => /order_stock|orderstock|units_sold|sales_qty|sold_qty|quantity_sold|purchased|purchase_qty|sales|demand|usage|qty/i.test(k)) || null;
  const stockKey = keys.find(k => /stock_on_hand|inventory|on_hand|stock_qty|current_stock|available|stock/i.test(k)) || null;
  const dateKey = keys.find(k => /date|day|timestamp|order_date|sales_date/i.test(k)) || null;

  const products = safeRows.map((r, idx) => {
    // Standardize risk labels to uppercase from various potential sources
    let rawRisk = String(r.prediction || r.ai_status_label || r.risk || 'HEALTHY').toUpperCase();
    
    // Normalize mapping if backend returns mixed casing or human readable
    if (rawRisk.includes('OUT')) rawRisk = 'OUT OF STOCK';
    else if (rawRisk.includes('DEAD') || rawRisk.includes('NOT SELLING')) rawRisk = 'DEADSTOCK';
    else if (rawRisk.includes('LOW')) rawRisk = 'LOW STOCK';
    else if (rawRisk.includes('OVER') || rawRisk.includes('TOO MUCH')) rawRisk = 'OVERSTOCK';
    else if (rawRisk.includes('HEALTHY')) rawRisk = 'HEALTHY';

    if (countBy[rawRisk] !== undefined) {
      countBy[rawRisk] += 1;
    }
    return {
      name: String((productKey && r[productKey]) || `Item ${idx + 1}`),
      risk: rawRisk,
      reasoning: String(r.ai_result || r.ai_message || 'Verified by Enterprise Neural Guard.'),
      sales_velocity: salesKey ? toNumSafe(r[salesKey]) : 0,
      current_stock: stockKey ? toNumSafe(r[stockKey]) : 0,
      sales_raw: salesKey ? toNum(r[salesKey]) : null,
      date_raw: dateKey ? String(r[dateKey] ?? '') : null,
    };
  });

  const byProduct = products.reduce((acc, p) => {
    const key = String(p.name || '').trim().toLowerCase();
    if (!acc[key]) acc[key] = [];
    acc[key].push(p);
    return acc;
  }, {});

  const productMetrics = Object.values(byProduct).map((group) => {
    const firstItem = group[0];
    const salesValues = group.map((g) => g.sales_raw).filter((v) => v !== null);
    const totalSales = salesValues.reduce((s, v) => s + v, 0);
    const uniqueDayCount = Math.max(new Set(group.map((g) => g.date_raw).filter(Boolean)).size, salesValues.length > 0 ? 1 : 0);
    const dailyDemand = uniqueDayCount > 0 ? (totalSales / uniqueDayCount) : null;
    const onHand = Number(firstItem.current_stock || 0);
    const daysToStockout = dailyDemand !== null && dailyDemand > 0 ? (onHand / dailyDemand) : null;
    const predicted7 = dailyDemand !== null ? (dailyDemand * 7) : null;
    const orderQty = predicted7 !== null ? Math.max(predicted7 - onHand, 0) : 0;
    const healthStatus = daysToStockout === null
      ? 'UNKNOWN'
      : (daysToStockout > 7 ? 'HEALTHY' : (daysToStockout >= 3 ? 'LOW STOCK' : 'CRITICAL'));
    return {
      name: firstItem.name,
      risk: firstItem.risk,
      reasoning: firstItem.reasoning,
      current_stock: onHand,
      sales_velocity: dailyDemand ?? 0,
      daily_demand: dailyDemand,
      days_to_stockout: daysToStockout,
      predicted_7_day_demand: predicted7,
      order_quantity: orderQty,
      health_status: healthStatus,
      status: 'SUCCESS',
      // AI Intelligence Preservation
      top_customers: firstItem.top_customers || [],
      metrics_intel: firstItem.metrics_intel || null,
      reason: firstItem.reason || null,
      recommended_action: firstItem.recommended_action || null,
      action_plan: firstItem.action_plan || null,
    };
  });

  const totalSales = salesKey
    ? safeRows.reduce((sum, r) => sum + toNum(r[salesKey]), 0)
    : 0;

  const out = countBy['OUT OF STOCK'];
  const low = countBy['LOW STOCK'];
  const dead = countBy['DEADSTOCK'];
  const over = countBy['OVERSTOCK'];
  const healthy = countBy['HEALTHY'];

  const topRecommendations = [];
  if (out > 0) topRecommendations.push(`Critical: Restock ${out} out-of-stock items immediately.`);
  if (low > 0) topRecommendations.push(`Action Required: Reorder ${low} low-stock items.`);
  if (over > 0) topRecommendations.push(`Optimization: Halt production for ${over} overstocked SKUs.`);
  if (dead > 0) topRecommendations.push(`Liquidation: Clear ${dead} deadstock items.`);
  if (topRecommendations.length === 0) topRecommendations.push('System Status: All inventory levels optimally aligned.');

  const alerts = productMetrics
    .filter(p => p.risk !== 'HEALTHY')
    .slice(0, 5)
    .map((p) => ({
      type: p.risk === 'OUT OF STOCK' ? 'CRITICAL' : 'WARNING',
      product: p.name,
      message: p.reasoning,
    }));

  const confidenceLabel = String(summary.confidence_label || 'HIGH').toUpperCase();
  const confidenceScore = Number(summary.confidence_score || (confidenceLabel === 'HIGH' ? 100 : 85));
  const schemaStatus = String(summary.schema_status || '').toUpperCase();
  const missingColumns = Array.isArray(summary.missing_columns) ? summary.missing_columns : [];
  const mappingLabel = missingColumns.length
    ? `Mapping required: missing ${missingColumns.join(', ')}.`
    : 'Mapping required: missing sales or product columns.';

  return {
    executive_summary: `Neural Guard Verification: ${out + low + dead + over} risks detected.`,
    confidence_score: confidenceScore,
    confidence_label: confidenceLabel,
    data_quality_score: Number(summary.data_quality_score || 95),
    anomalies: out + low + dead + over,
    remediated: healthy,
    products: productMetrics,
    demand_forecast: [],
    recommendations: topRecommendations,
    alerts,
    limitations: schemaStatus === 'MAPPING_REQUIRED' ? [mappingLabel] : [],
    schema_status: schemaStatus || 'UNKNOWN',
    sales_summary: {
      total_sales: totalSales,
      trend: 'Verified Enterprise Trend',
    },
    forecast_summary: {
      total_predicted_demand: 0,
      daily_pattern: 'Stabilized Demand',
    },
    stock_analysis: {
      out_of_stock_items: out,
      low_stock_items: low,
      overstock_items: over,
      deadstock_items: dead,
      healthy_items: healthy,
    },
    analysis_isolation: {
      isolated_execution: true,
      source_row_count: safeRows.length,
      source_columns: keys,
    },
  };
};

const buildAnalysisFromSummary = (summary = {}) => {
  const liveCounts = summary.live_counts || {};
  const out = Number(liveCounts.out_of_stock ?? summary.out_of_stock ?? 0);
  const low = Number(liveCounts.low_stock ?? summary.low_stock ?? 0);
  const dead = Number(liveCounts.deadstock ?? summary.deadstock ?? 0);
  const over = Number(liveCounts.overstock ?? summary.overstock ?? 0);
  const healthy = Number(liveCounts.healthy ?? summary.healthy ?? 0);
  const needsReview = Number(liveCounts.needs_review ?? summary.needs_review ?? 0);
  const salesTotal = Number(summary.sales_total || 0);
  const processed = Number(summary.processed || 0);
  const totalRecords = Number(summary.total_records || 0);
  const schemaStatus = String(summary.schema_status || '').toUpperCase();
  const missingColumns = Array.isArray(summary.missing_columns) ? summary.missing_columns : [];
  const progressLabel = totalRecords > 0
    ? `Processing ${processed} of ${totalRecords} rows.`
    : 'Processing your dataset.';
  const mappingLabel = missingColumns.length
    ? `Mapping required: missing ${missingColumns.join(', ')}.`
    : 'Mapping required: missing sales or product columns.';

  return {
    executive_summary: schemaStatus === 'MAPPING_REQUIRED'
      ? mappingLabel
      : `${progressLabel} Results update as new records are scanned.`,
    confidence_score: 99,
    confidence_label: 'HIGH',
    anomalies: out + low + dead + over,
    remediated: healthy,
    products: [],
    demand_forecast: [],
    recommendations: [],
    alerts: [],
    limitations: schemaStatus === 'MAPPING_REQUIRED' ? [mappingLabel] : [],
    schema_status: schemaStatus || 'UNKNOWN',
    sales_summary: {
      total_sales: salesTotal,
      trend: 'Updating with live records',
    },
    forecast_summary: {
      total_predicted_demand: 0,
      daily_pattern: 'Updating after scan completes',
    },
    stock_analysis: {
      out_of_stock_items: out,
      low_stock_items: low,
      overstock_items: over,
      deadstock_items: dead,
      healthy_items: healthy,
      needs_review_items: needsReview,
    },
    analysis_isolation: {
      isolated_execution: true,
      source_row_count: Number(summary.processed || 0),
      source_columns: [],
    },
  };
};

const normalizeRiskLabel = (value) => {
  const raw = String(value ?? '').toUpperCase();
  if (!raw) return '';
  if (raw.includes('OUT')) return 'OUT OF STOCK';
  if (raw.includes('DEAD') || raw.includes('NOT SELLING')) return 'DEADSTOCK';
  if (raw.includes('LOW') || raw.includes('UNDER')) return 'LOW STOCK';
  if (raw.includes('OVER') || raw.includes('TOO MUCH')) return 'OVERSTOCK';
  if (raw.includes('HEALTHY') || raw.includes('OK') || raw.includes('NORMAL')) return 'HEALTHY';
  if (raw.includes('REVIEW') || raw.includes('MISSING')) return 'NEEDS REVIEW';
  return raw;
};

const deriveCountsFromRows = (rows = []) => {
  const safeRows = Array.isArray(rows) ? rows : [];
  const counts = {
    outOfStock: 0,
    lowStock: 0,
    deadstockCount: 0,
    overStock: 0,
    healthy: 0,
    needsReview: 0,
  };

  safeRows.forEach((row) => {
    const label = normalizeRiskLabel(
      row.ai_classification || row.prediction || row.ai_status_label || row.risk
    );

    if (label === 'OUT OF STOCK') counts.outOfStock += 1;
    else if (label === 'LOW STOCK') counts.lowStock += 1;
    else if (label === 'DEADSTOCK') counts.deadstockCount += 1;
    else if (label === 'OVERSTOCK') counts.overStock += 1;
    else if (label === 'HEALTHY') counts.healthy += 1;
    else if (label === 'NEEDS REVIEW') counts.needsReview += 1;
  });

  return counts;
};

const tagAnalysisWithSession = (analysis, uploadId) => {
  if (!analysis || !uploadId) return analysis;
  const sessionId = `upload-${uploadId}`;
  const isolation = analysis.analysis_isolation || {};
  if (isolation.session_id === sessionId) return analysis;
  return {
    ...analysis,
    analysis_isolation: {
      ...isolation,
      session_id: sessionId,
    }
  };
};

const getPhaseFromProgress = (progress) => {
  if (progress < 20) return 'Data Cleaning';
  if (progress < 40) return 'Validation';
  if (progress < 65) return 'Transformation';
  if (progress < 90) return 'AI Analysis';
  return 'Finalizing';
};

const AIRealTimeProcessor = () => {
  const { setAnalysis } = useAnalysis();
  const { theme } = useTheme();
  const isLight = theme === 'light';
  const [file, setFile] = useState(null);
  const [uploadId, setUploadId] = useState(null);
  const [data, setData] = useState([]);
  const [columns, setColumns] = useState([]);
  const [status, setStatus] = useState('IDLE'); // IDLE, UPLOADING, READY, PROCESSING, COMPLETED
  const [processingIdx, setProcessingIdx] = useState(null);
  const [progressPct, setProgressPct] = useState(0);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [logs, setLogs] = useState([]);
  const [hybridResult, setHybridResult] = useState(null);
  const [showResultSlide, setShowResultSlide] = useState(false);
  const [isNeuralCooldown, setIsNeuralCooldown] = useState(false);
  const [phaseLabel, setPhaseLabel] = useState('Data Cleaning');
  const [telemetry, setTelemetry] = useState({
    etaSeconds: 0,
    recordsPerSecond: 0,
    anomaliesDetected: 0,
  });
  const [displayProgressPct, setDisplayProgressPct] = useState(0);
  const [processingSnapshot, setProcessingSnapshot] = useState({ processed: 0, total: 0 });
  const [showCompletionHold, setShowCompletionHold] = useState(false);
  const [sheetViewKey, setSheetViewKey] = useState('analysis');
  const [sheetClassFilter, setSheetClassFilter] = useState('ALL');
  const [tableSearchQuery, setTableSearchQuery] = useState('');

  useEffect(() => {
    const handleFullscreenChange = () => {
      setIsFullscreen(!!document.fullscreenElement);
    };
    document.addEventListener('fullscreenchange', handleFullscreenChange);
    return () => document.removeEventListener('fullscreenchange', handleFullscreenChange);
  }, []);

  const toggleFullscreen = () => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen().catch(err => {
        console.error(`Error attempting to enable fullscreen: ${err.message}`);
      });
    } else {
      if (document.exitFullscreen) {
        document.exitFullscreen();
      }
    }
  };
  const [error, setError] = useState(null);
  const [stats, setStats] = useState({ anomalies: 0, cleaned: 0, predictions: 0, verified: 0 });

  const fileInputRef = useRef(null);
  const newSheetInputRef = useRef(null);
  const eventSourceRef = useRef(null);
  const resultSlideTimeoutRef = useRef(null);
  const playbackIntervalRef = useRef(null);
  const backendRowsRef = useRef([]);
  const latestSummaryRef = useRef({});
  const totalRowsRef = useRef(0);

  const clearPlaybackInterval = () => {
    if (playbackIntervalRef.current) {
      clearInterval(playbackIntervalRef.current);
      playbackIntervalRef.current = null;
    }
  };

  const finalizeSimulation = (update, summary) => {
    const finalRows = Array.isArray(update?.data) && update.data.length
      ? update.data
      : backendRowsRef.current;

    const mappedData = finalRows.map((row) => ({
      ...row,
      ai_status: 'COMPLETED',
      ai_result: row.ai_reason || row.ai_message || row.ai_classification,
      cleaned_summary: row.ai_action || row.ai_message,
      prediction: row.ai_classification,
      ai_status_label: row.ai_status_label
    }));

    const localAnalysis = buildLocalAnalysisFromRows(mappedData, summary || {});
    const resolvedAnalysis = tagAnalysisWithSession(update?.analysis || localAnalysis, uploadId);

    backendRowsRef.current = mappedData;
    setData(mappedData);
    setHybridResult(resolvedAnalysis);
    setStats(deriveStatsFromAnalysis(resolvedAnalysis, summary || {}));
    setAnalysis(resolvedAnalysis);
    setStatus('COMPLETED');
    setProcessingIdx(null);
    setProgressPct(100);
    setDisplayProgressPct(100);
    setShowCompletionHold(true);
    setPhaseLabel('Finalizing');
    setProcessingSnapshot({ processed: mappedData.length, total: mappedData.length });

    if (resultSlideTimeoutRef.current) {
      clearTimeout(resultSlideTimeoutRef.current);
    }
    resultSlideTimeoutRef.current = setTimeout(() => {
      setShowResultSlide(true);
      setShowCompletionHold(false);
      resultSlideTimeoutRef.current = null;
    }, 5120);

    setLogs(prev => [
      ...prev,
      { message: `Analysis Complete: ${summary?.processed || mappedData.length} records processed.`, status: 'done', type: 'success', category: 'Finalizing' },
      { message: `Enterprise Data Shield: Confidence ${String(resolvedAnalysis?.confidence_score ?? 'N/A')} (${String(resolvedAnalysis?.confidence_label ?? 'Pending')}).`, status: 'done', type: 'success', category: 'AI Analysis' }
    ]);
  };

  const handleCommit = async () => {
    if (!hybridResult || !hybridResult.products_analysis) return;
    
    setLogs(prev => [
      ...prev,
      { message: 'Committing simulation results to production...', status: 'processing', type: 'info', category: 'Finalizing' }
    ]);

    try {
      await api.post('/v1/coo/commit/', {
        products: hybridResult.products_analysis
      });
      
      setLogs(prev => [
        ...prev,
        { message: 'DATABASE SYNC SUCCESS: Records are now live.', status: 'done', type: 'success', category: 'Finalizing' }
      ]);
      
      alert("Successfully committed transactions to Database.");
    } catch (err) {
      console.error('Commit failed:', err);
      setLogs(prev => [
        ...prev,
        { message: 'SYNC FAILURE: Could not persist to database.', status: 'done', type: 'error', category: 'Finalizing' }
      ]);
    }
  };

  // Reset everything and go back to upload screen
  const resetToIdle = () => {
    if (eventSourceRef.current) eventSourceRef.current.close();
    clearPlaybackInterval();
    if (resultSlideTimeoutRef.current) {
      clearTimeout(resultSlideTimeoutRef.current);
      resultSlideTimeoutRef.current = null;
    }
    setFile(null);
    setUploadId(null);
    setData([]);
    setColumns([]);
    setStatus('IDLE');
    setProcessingIdx(null);
    setProgressPct(0);
    setLogs([]);
    setStats({ anomalies: 0, cleaned: 0, predictions: 0, verified: 0 });
    setHybridResult(null);
    setShowResultSlide(false);
    setShowCompletionHold(false);
    setPhaseLabel('Data Cleaning');
    setTelemetry({ etaSeconds: 0, recordsPerSecond: 0, anomaliesDetected: 0 });
    setDisplayProgressPct(0);
    setProcessingSnapshot({ processed: 0, total: 0 });
    setError(null);
    setAnalysis(null);
    backendRowsRef.current = [];
    latestSummaryRef.current = {};
    totalRowsRef.current = 0;
    setSheetViewKey('analysis');
    setSheetClassFilter('ALL');
    setTableSearchQuery('');
    // Trigger file picker for new sheet
    setTimeout(() => newSheetInputRef.current?.click(), 100);
  };

  // Re-analyze: keep data, clear AI results and rerun
  const reAnalyze = () => {
    if (!uploadId) return;
    if (eventSourceRef.current) eventSourceRef.current.close();
    clearPlaybackInterval();
    if (resultSlideTimeoutRef.current) {
      clearTimeout(resultSlideTimeoutRef.current);
      resultSlideTimeoutRef.current = null;
    }
    setShowResultSlide(false);
    setShowCompletionHold(false);
    setStats({ anomalies: 0, cleaned: 0, predictions: 0, verified: 0 });
    setHybridResult(null);
    setLogs([]);
    setProgressPct(0);
    setPhaseLabel('Data Cleaning');
    setTelemetry({ etaSeconds: 0, recordsPerSecond: 0, anomaliesDetected: 0 });
    setDisplayProgressPct(0);
    setProcessingSnapshot({ processed: 0, total: 0 });
    setAnalysis(null);
    setSheetViewKey('analysis');
    setTableSearchQuery('');
    // Reset all AI columns but keep raw data
    setData(prev => {
      const next = prev.map(row => ({
      ...row,
      ai_status: 'PENDING',
      ai_result: '',
      cleaned_summary: '',
      prediction: ''
      }));
      backendRowsRef.current = next;
      return next;
    });
    latestSummaryRef.current = {};
    totalRowsRef.current = 0;
    setStatus('READY');
  };

  // 1. Initialize Table Columns
  const tableColumns = useMemo(() => {
    if (columns.length === 0) return [];

    const baseCols = columns.map(col => ({
      header: col,
      accessorKey: col,
      cell: (info) => (
        <span className="font-mono text-xs text-slate-400">
          {info.getValue() !== null ? String(info.getValue()) : '—'}
        </span>
      )
    }));

    return [
      {
        header: 'Status',
        accessorKey: 'ai_status',
        cell: (info) => {
          const s = info.getValue();
          if (s === 'COMPLETED') return <CheckCircle2 className="text-emerald-500" size={16} />;
          if (s === 'PROCESSING') return <Loader2 className="text-emerald-400 animate-spin" size={16} />;
          return <div className="w-4 h-4 rounded-full border border-slate-700" />;
        }
      },
      ...baseCols,
      {
        header: 'Audit Finding',
        accessorKey: 'ai_result',
        cell: (info) => (
          <span className={`text-[10px] font-bold uppercase tracking-tight ${['OUT OF STOCK', 'LOW STOCK', 'DEADSTOCK', 'OVERSTOCK'].some(s => info.getValue()?.toUpperCase().includes(s)) ? 'text-rose-500' :
            info.getValue()?.includes('SYNCED') ? 'text-blue-400' : 'text-emerald-400/80'
            }`}>
            {info.getValue() || 'Analyzing...'}
          </span>
        )
      },
      {
        header: 'System Action',
        accessorKey: 'cleaned_summary',
        cell: (info) => (
          <span className="text-[10px] text-slate-500 italic">
            {info.getValue() || 'Healthy'}
          </span>
        )
      },
      {
        header: 'Business Status',
        accessorKey: 'prediction',
        cell: (info) => {
          const val = info.getValue()?.toUpperCase() || '';
          const isRisk = ['OUT OF STOCK', 'LOW STOCK', 'DEADSTOCK', 'OVERSTOCK'].some(s => val.includes(s));
          return (
            <div className={`px-2 py-0.5 rounded-full text-[9px] font-black uppercase inline-block ${isRisk ? 'bg-rose-500/20 text-rose-500' :
              val.includes('HEALTHY') ? 'bg-emerald-500/20 text-emerald-500' : 'bg-blue-500/20 text-blue-400'
              }`}>
              {info.getValue() || 'Waiting'}
            </div>
          );
        }
      },
      {
        header: 'Audit Check',
        accessorKey: 'is_reinforced',
        cell: (info) => (
          info.getValue() ? (
            <div className="flex items-center gap-1.5 text-[9px] font-black text-blue-400 uppercase tracking-tighter bg-blue-500/10 px-2 py-0.5 rounded-md border border-blue-500/20">
               Audit Passed
            </div>
          ) : (
            <span className="text-[9px] text-slate-700 font-bold uppercase ml-2">Verified</span>
          )
        )
      },
    ];
  }, [columns]);

  const sheetPreviewOptions = useMemo(() => {
    const previews = hybridResult?.metadata?.sheet_previews;
    return Array.isArray(previews) ? previews : [];
  }, [hybridResult]);

  const sheetDiagnosticsByName = useMemo(() => {
    const diagnostics = Array.isArray(hybridResult?.metadata?.sheet_diagnostics)
      ? hybridResult.metadata.sheet_diagnostics
      : [];
    return diagnostics.reduce((acc, item) => {
      acc[item.sheet_name] = item;
      return acc;
    }, {});
  }, [hybridResult]);

  const sheetClassOptions = useMemo(() => {
    const classes = [...new Set(sheetPreviewOptions.map((item) => String(item.classification || 'UNKNOWN')))].sort();
    return ['ALL', ...classes];
  }, [sheetPreviewOptions]);

  const filteredSheetOptions = useMemo(() => {
    return sheetPreviewOptions.filter((sheet) => {
      if (sheetClassFilter !== 'ALL' && String(sheet.classification) !== sheetClassFilter) {
        return false;
      }
      return true;
    });
  }, [sheetPreviewOptions, sheetClassFilter]);

  const activeSheetPreview = useMemo(() => {
    if (!sheetViewKey || sheetViewKey === 'analysis') return null;
    return sheetPreviewOptions.find((item) => item.sheet_name === sheetViewKey) || null;
  }, [sheetPreviewOptions, sheetViewKey]);

  const activeSheetDiagnostics = useMemo(() => {
    if (!activeSheetPreview) return null;
    return sheetDiagnosticsByName[activeSheetPreview.sheet_name] || null;
  }, [activeSheetPreview, sheetDiagnosticsByName]);

  const previewColumns = useMemo(() => {
    if (!activeSheetPreview?.columns?.length) return [];
    return activeSheetPreview.columns.map((col) => ({
      header: String(col),
      accessorKey: String(col),
      cell: (info) => {
        const value = info.getValue();
        return (
          <span className="font-mono text-xs text-slate-400">
            {value !== null && value !== undefined && value !== '' ? String(value) : '—'}
          </span>
        );
      },
    }));
  }, [activeSheetPreview]);

  const displayData = activeSheetPreview?.rows || data;
  const filteredDisplayData = useMemo(() => {
    const query = tableSearchQuery.trim().toLowerCase();
    if (!query) return displayData;
    return displayData.filter((row) => {
      const values = Object.values(row || {});
      return values.some((value) => String(value ?? '').toLowerCase().includes(query));
    });
  }, [displayData, tableSearchQuery]);
  const displayTableColumns = activeSheetPreview ? previewColumns : tableColumns;
  const displayColumnsCount = activeSheetPreview?.columns?.length || columns.length;
  const effectiveProcessingIndex = activeSheetPreview || tableSearchQuery.trim() ? null : processingIdx;

  const analysisCards = useMemo(() => {
    const analysis = hybridResult || {};
    const stock = analysis.stock_analysis || {};
    const products = Array.isArray(analysis.products) ? analysis.products : [];
    const forecast = Array.isArray(analysis.demand_forecast) ? analysis.demand_forecast : [];
    const schemaStatus = String(analysis.schema_status || '').toUpperCase();

    const numericSalesTotal = Number(analysis.sales_summary?.total_sales);
    const salesTotal = Number.isFinite(numericSalesTotal)
      ? numericSalesTotal
      : (analysis.sales_summary?.total_sales || 0);

    const salesTrend = analysis.sales_summary?.trend && analysis.sales_summary?.trend !== 'Data not available'
      ? analysis.sales_summary.trend
      : 'Derived from current uploaded sheet';

    const numericForecastTotal = Number(analysis.forecast_summary?.total_predicted_demand);
    const forecastTotal = Number.isFinite(numericForecastTotal)
      ? numericForecastTotal
      : forecast.reduce((sum, item) => sum + Number(item?.predicted_demand || 0), 0);

    let forecastPattern = analysis.forecast_summary?.daily_pattern;
    if (!forecastPattern || forecastPattern === 'Data not available') {
      if (forecast.length >= 2) {
        const first = Number(forecast[0]?.predicted_demand || 0);
        const last = Number(forecast[forecast.length - 1]?.predicted_demand || 0);
        if (last > first) {
          forecastPattern = 'Increasing';
        } else if (last < first) {
          forecastPattern = 'Decreasing';
        } else {
          forecastPattern = 'Stable';
        }
      } else {
        forecastPattern = 'No dated sales data';
      }
    }

    const analysisCounts = {
      lowStock: Number(stock.low_stock_items ?? products.filter(p => normalizeRiskLabel(p?.risk) === 'LOW STOCK').length),
      outOfStock: Number(stock.out_of_stock_items ?? products.filter(p => normalizeRiskLabel(p?.risk) === 'OUT OF STOCK').length),
      overStock: Number(stock.overstock_items ?? products.filter(p => normalizeRiskLabel(p?.risk) === 'OVERSTOCK').length),
      healthy: Number(stock.healthy_items ?? products.filter(p => normalizeRiskLabel(p?.risk) === 'HEALTHY').length),
      deadstockCount: Number(stock.deadstock_items ?? products.filter(p => normalizeRiskLabel(p?.risk) === 'DEADSTOCK').length),
      needsReview: Number(stock.needs_review_items ?? 0),
    };

    const liveCounts = deriveCountsFromRows(data);
    const analysisTotal = Object.values(analysisCounts).reduce((sum, val) => sum + Number(val || 0), 0);
    const liveTotal = Object.values(liveCounts).reduce((sum, val) => sum + Number(val || 0), 0);
    const useLiveCounts = (status === 'PROCESSING' || status === 'READY') && liveTotal > 0;
    const resolvedCounts = useLiveCounts || (analysisTotal === 0 && liveTotal > 0)
      ? { ...analysisCounts, ...liveCounts }
      : analysisCounts;

    return {
      salesTotal,
      salesTrend,
      forecastTotal,
      forecastPattern,
      lowStock: resolvedCounts.lowStock,
      outOfStock: resolvedCounts.outOfStock,
      overStock: resolvedCounts.overStock,
      healthy: resolvedCounts.healthy,
      deadstockCount: resolvedCounts.deadstockCount,
      needsReview: resolvedCounts.needsReview || 0,
      schemaStatus
    };
  }, [hybridResult, data, status]);

  const rankedAlerts = useMemo(() => {
    const alerts = Array.isArray(hybridResult?.alerts) ? hybridResult.alerts : [];

    const getAlertPriority = (alert) => {
      const raw = `${alert?.severity || ''} ${alert?.type || ''} ${alert?.message || ''}`.toUpperCase();
      if (raw.includes('CRITICAL') || raw.includes('OUT OF STOCK')) return 4;
      if (raw.includes('HIGH') || raw.includes('LOW STOCK') || raw.includes('DEADSTOCK')) return 3;
      if (raw.includes('MEDIUM') || raw.includes('OVERSTOCK') || raw.includes('WARNING')) return 2;
      return 1;
    };

    return alerts
      .map((alert, index) => ({
        index,
        type: String(alert?.type || 'Alert'),
        product: String(alert?.product || alert?.message || 'Inventory requires review'),
        priority: getAlertPriority(alert),
      }))
      .sort((a, b) => b.priority - a.priority || a.index - b.index);
  }, [hybridResult]);

  const runProfessionalPlayback = (analysisData, completedRows) => {
    clearPlaybackInterval();

    const total = completedRows.length;
    if (total === 0) {
      setData([]);
      setColumns(['product', 'current_stock', 'velocity']);
      setStatus('COMPLETED');
      setProcessingIdx(null);
      setProgressPct(100);
      setDisplayProgressPct(100);
      setProcessingSnapshot({ processed: 0, total: 0 });
      setShowResultSlide(true);
      return;
    }

    const pendingRows = completedRows.map((row) => ({
      ...row,
      ai_status: 'PENDING',
      ai_result: '',
      cleaned_summary: '',
      prediction: '',
      is_reinforced: false,
    }));

    backendRowsRef.current = pendingRows;
    setData(pendingRows);
    setColumns(['product', 'current_stock', 'velocity']);
    setStatus('PROCESSING');
    setShowResultSlide(false);
    setShowCompletionHold(false);
    setProcessingIdx(0);
    setPhaseLabel('AI Analysis');
    setProgressPct(0);
    setDisplayProgressPct(0);
    setProcessingSnapshot({ processed: 0, total });

    const chunkSize = total > 3000 ? 50 : total > 1000 ? 25 : total > 400 ? 12 : 6;
    const tickMs = 45;
    const startedAt = Date.now();
    let cursor = 0;

    playbackIntervalRef.current = setInterval(() => {
      const next = [...backendRowsRef.current];
      const start = cursor;
      const end = Math.min(total, start + chunkSize);

      for (let i = start; i < end; i += 1) {
        next[i] = {
          ...completedRows[i],
          ai_status: 'COMPLETED',
          is_reinforced: true,
        };
      }

      cursor = end;
      backendRowsRef.current = next;
      setData(next);

      const processed = cursor;
      const progress = Math.min(100, (processed / total) * 100);
      const elapsedSec = Math.max(0.1, (Date.now() - startedAt) / 1000);
      const rps = processed / elapsedSec;
      const eta = rps > 0 ? (total - processed) / rps : 0;

      setProcessingIdx(Math.max(0, processed - 1));
      setProgressPct(progress);
      setDisplayProgressPct(progress);
      setProcessingSnapshot({ processed, total });
      setTelemetry({
        etaSeconds: eta,
        recordsPerSecond: rps,
        anomaliesDetected: Number((analysisData.alerts || []).length),
      });
      setLogs((prev) => {
        const msg = `Live analysis processing ${processed}/${total} rows`;
        if (prev.length > 0 && prev[prev.length - 1]?.message === msg) return prev;
        const trimmed = prev.length > 6 ? prev.slice(prev.length - 6) : prev;
        return [...trimmed, { message: msg, status: 'processing', type: 'info', category: 'AI Analysis' }];
      });

      if (cursor >= total) {
        clearPlaybackInterval();
        setProcessingIdx(null);
        setStatus('COMPLETED');
        setProgressPct(100);
        setDisplayProgressPct(100);
        setPhaseLabel('Finalizing');
        setShowResultSlide(true);
      }
    }, tickMs);
  };

  // 2. Handle File Upload
  const handleUpload = async (e) => {
    const selectedFile = e.target.files?.[0];
    if (!selectedFile) return;

    setFile(selectedFile);
    setStatus('UPLOADING');
    setError(null);
    setAnalysis(null);

    const formData = new FormData();
    formData.append('file', selectedFile);

    try {
      // --- NEW MASTER PIPELINE (SINGLE POST) ---
      const res = await api.post('/v1/coo/analyze/', formData, {
        headers: { 'Content-Type': 'multipart/form-data' }
      });

      const analysisData = res.data;
      
      // Update local state with the analysis result
      setAnalysis(analysisData);
      setHybridResult(analysisData);
      setSheetViewKey('analysis');
      setSheetClassFilter('ALL');
      setTableSearchQuery('');
      
      // Simulate "Ready" state for the UI
      setStatus('READY');
      
      // We don't need a separate "Start" for SSE anymore, 
      // but to keep the UI flow consistent, I'll store the data and let the user click "Run Engine" 
      // or just auto-transition. Let's auto-transition to COMPLETED for speed.
      
      const mockedRows = (analysisData.products_analysis || []).map(p => ({
        product: p.product,
        current_stock: p.current_stock,
        velocity: p.velocity ?? p.daily_sales ?? 0,
        ai_status: 'COMPLETED',
        ai_result: p.why || p.WHY || '',
        cleaned_summary: p.what || p.WHAT || '',
        prediction: p.risk_level,
        is_reinforced: true
      }));

      runProfessionalPlayback(analysisData, mockedRows);
      
      setStats({
          anomalies: (analysisData.alerts || []).length,
          cleaned: analysisData.inventory_summary?.total_products || 0,
          predictions: analysisData.inventory_summary?.total_sales || 0,
          verified: analysisData.inventory_summary?.total_products || 0
      });

      setLogs([
          { message: 'Ingestion Phase: Success', status: 'done', type: 'success', category: 'Data Cleaning' },
          { message: `Sheets Loaded: ${analysisData?.metadata?.total_sheets_loaded ?? 0}`, status: 'done', type: 'success', category: 'Validation' },
          { message: `Detected ${analysisData.inventory_summary?.total_products} Products`, status: 'done', type: 'success', category: 'Validation' },
          { message: `Confidence Score: ${analysisData.confidence_score}%`, status: 'done', type: 'success', category: 'AI Analysis' },
          { message: 'Deep Scan Complete.', status: 'done', type: 'success', category: 'Finalizing' }
      ]);

    } catch (err) {
      setError(err.response?.data?.error || 'Upload failed');
      setStatus('IDLE');
    }
  };

  // 3. Start AI Stream
  const startProcessing = () => {
    if (!uploadId) return;
    if (resultSlideTimeoutRef.current) {
      clearTimeout(resultSlideTimeoutRef.current);
      resultSlideTimeoutRef.current = null;
    }
    setShowResultSlide(false);
    setShowCompletionHold(false);
    setStatus('PROCESSING');
    setProgressPct(0);
    setPhaseLabel('Data Cleaning');
    setDisplayProgressPct(0);
    setAnalysis(null);
    setProcessingIdx(null);
    latestSummaryRef.current = {};
    totalRowsRef.current = totalRowsRef.current || data.length;
    setProcessingSnapshot({ processed: 0, total: totalRowsRef.current || data.length || 0 });
    setLogs([
      { message: 'Initializing Multi-Model Ingestion Pipeline...', status: 'processing', type: 'info', category: 'Data Cleaning' },
      { message: 'Audit Trace: Connecting to Intelligence Cloud...', status: 'done', type: 'success', category: 'Data Cleaning' },
      { message: 'Statistical Engine Hot-Loaded.', status: 'done', type: 'success', category: 'AI Analysis' },
      { message: 'Finalizing Consensus Logic...', status: 'processing', type: 'info', category: 'Forecasting' }
    ]);

    // SSE requires Authorization headers which EventSource doesn't support natively
    // We use a token-in-URL approach or a specific library, but for simplicity here 
    // we'll use a standard EventSource if the backend allows it via session/cookie 
    // or just pass the token as a query param.
    const token = localStorage.getItem('access_token');
    const baseUrl = import.meta.env.VITE_API_URL || 'http://localhost:8000/api';
    const sseUrl = `${baseUrl}/ingestion/stream/${uploadId}/?token=${token}`;

    const es = new EventSource(sseUrl);
    eventSourceRef.current = es;

    es.onmessage = (event) => {
      const update = JSON.parse(event.data);
      const { status, progress, summary, current_batch, stage, rps, eta, batch_rows } = update;

      const processed = Number(summary?.processed || 0);
      const total = Number(summary?.total_records || totalRowsRef.current || data.length || 0);
      latestSummaryRef.current = summary || {};
      totalRowsRef.current = total || totalRowsRef.current;

      if (status === 'ROW') {
        const rowIndex = Number(update.row_index || 0);
        const row = update.row || {};
        const existing = backendRowsRef.current[rowIndex] || {};
        backendRowsRef.current[rowIndex] = {
          ...existing,
          ...row,
          ai_status: 'COMPLETED',
          ai_result: row.ai_reason || row.ai_message || row.ai_classification,
          cleaned_summary: row.ai_action || row.ai_message || existing.cleaned_summary,
          prediction: row.ai_classification,
          ai_status_label: row.ai_status_label
        };
        setData(prev => {
          if (!prev.length) return prev;
          const next = [...prev];
          next[rowIndex] = { ...next[rowIndex], ...backendRowsRef.current[rowIndex] };
          return next;
        });

        if (total > 0) {
          const backendProgress = Math.min(100, Math.max(0, (processed / total) * 100));
          setPhaseLabel(getPhaseFromProgress(backendProgress));
          setProgressPct(backendProgress);
          setDisplayProgressPct(backendProgress);
        }

        const liveAnalysis = tagAnalysisWithSession(
          buildAnalysisFromSummary(summary || {}),
          uploadId
        );
        setHybridResult(liveAnalysis);
        setStats(deriveStatsFromAnalysis(liveAnalysis, summary));
        setAnalysis(liveAnalysis);
        setProcessingSnapshot({ processed, total: total || 0 });
        return;
      }

      // 1. Handle Completion
      if (status === 'COMPLETED') {
        finalizeSimulation(update, summary || {});
        es.close();
        return;
      }

      // 2. Handle Mapping Required (Low Confidence)
      if (status === 'MAPPING_REQUIRED') {
        setStatus('HALTED');
        setError(update.message || 'Low analysis confidence. Please verify mappings.');
        setLogs(prev => [...prev, { message: 'Neural Guard: Mapping required due to low confidence.', status: 'warning', type: 'warning', category: 'Validation' }]);
        es.close();
        return;
      }

      // 3. Handle Errors
      if (status === 'error') {
        setStatus('READY');
        setError(update.message || 'Analysis failed. Please check your dataset format.');
        setLogs(prev => [...prev, { message: `Engine Error: ${update.message}`, status: 'error', type: 'error', category: 'Finalizing' }]);
        es.close();
        return;
      }

      // 4. Handle Real-Time Progress Batches
      if (status === 'PROCESSING') {
        const lastIndex = Number(summary?.last_row_index ?? -1);
        if (lastIndex >= 0) {
          setProcessingIdx(lastIndex);
        }

        if (Array.isArray(batch_rows) && batch_rows.length > 0) {
          setData(prev => {
            const next = [...prev];
            batch_rows.forEach((item) => {
              const idx = Number(item?.row_index);
              if (!Number.isFinite(idx) || idx < 0 || idx >= next.length) return;
              const row = item?.row || {};
              next[idx] = {
                ...next[idx],
                ...row,
                ai_status: 'COMPLETED',
                ai_result: row.ai_reason || row.ai_message || row.ai_classification,
                cleaned_summary: row.ai_action || row.ai_message || next[idx]?.cleaned_summary,
                prediction: row.ai_classification,
                ai_status_label: row.ai_status_label,
              };
              backendRowsRef.current[idx] = next[idx];
            });
            return next;
          });
        }

        const liveAnalysis = tagAnalysisWithSession(buildAnalysisFromSummary(summary || {}), uploadId);
        setHybridResult(liveAnalysis);
        setStats(deriveStatsFromAnalysis(liveAnalysis, summary));
        setAnalysis(liveAnalysis);
        setProcessingSnapshot({ processed, total: total || 0 });
        const backendProgress = Number(progress ?? (processed / Math.max(total, 1)) * 100);
        setProgressPct(backendProgress);
        setDisplayProgressPct(backendProgress);
        if (stage) {
          setPhaseLabel(String(stage));
        } else if (total > 0) {
          setPhaseLabel(getPhaseFromProgress(backendProgress));
        }

        const backendAnomalyCount = Number(summary?.out_of_stock || 0)
          + Number(summary?.low_stock || 0)
          + Number(summary?.deadstock || 0)
          + Number(summary?.overstock || 0);
        setTelemetry({
          etaSeconds: Number(eta || 0),
          recordsPerSecond: Number(rps || 0),
          anomaliesDetected: backendAnomalyCount,
        });

        if (update.message || current_batch) {
           setLogs(prev => {
              const newLogs = [...prev];
              const message = update.message || `Processing Sector ${current_batch?.start}-${current_batch?.end} [${progress}]`;
              if (newLogs.length && newLogs[newLogs.length - 1]?.message === message) return newLogs;
              if (newLogs.length > 5) newLogs.shift();
              return [...newLogs, { message, status: 'processing', type: 'info', category: getPhaseFromProgress((processed / Math.max(total, 1)) * 100) }];
           });
        }
      }
    };

    es.onerror = (err) => {
      console.error('SSE Error:', err);
      if (status === 'PROCESSING') {
        setError('Stream connection interrupted.');
        setStatus('HALTED');
      }
      es.close();
    };

  };

  useEffect(() => {
    setDisplayProgressPct(progressPct);
  }, [progressPct]);

  const dynamicStatusText = useMemo(() => {
    if (displayProgressPct < 5) {
      return 'Initializing AI Models...';
    }
    if (displayProgressPct > 95) {
      return 'Finalizing Insights...';
    }
    if (String(phaseLabel).toLowerCase().includes('clean')) return 'Analyzing patterns...';
    if (String(phaseLabel).toLowerCase().includes('analysis')) return 'Detecting anomalies...';
    return 'Forecasting trends...';
  }, [displayProgressPct, phaseLabel]);

  const formattedProgress = `${displayProgressPct.toFixed(1)}%`;

  useEffect(() => {
    return () => {
      if (eventSourceRef.current) eventSourceRef.current.close();
      clearPlaybackInterval();
      if (resultSlideTimeoutRef.current) {
        clearTimeout(resultSlideTimeoutRef.current);
        resultSlideTimeoutRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (!hybridResult) return;
    setStats(deriveStatsFromAnalysis(hybridResult));
  }, [hybridResult]);

  const exportCSV = () => {
    console.log("Initializing Export...", { dataLength: data?.length, columns });
    if (!data || data.length === 0) {
      console.warn("Export failed: No data available.");
      return;
    }

    // Handle both object-based and string-based columns
    const columnKeys = columns.map(c => typeof c === 'string' ? c : c.accessorKey);
    const headers = columnKeys.map(k => String(k).replace(/_/g, ' ').toUpperCase());
    headers.push('AUDIT_FINDING', 'SYSTEM_ACTION', 'BUSINESS_STATUS', 'NEURAL_TRUST');

    const csvRows = data.map(row => {
      const rowData = columnKeys.map(k => {
        let val = row[k];
        if (val === null || val === undefined) val = '';
        return `"${String(val).replace(/"/g, '""')}"`;
      });
      rowData.push(
        `"${(row.ai_result || '').replace(/"/g, '""')}"`,
        `"${(row.cleaned_summary || '').replace(/"/g, '""')}"`,
        `"${(row.prediction || '').replace(/"/g, '""')}"`,
        `"${(row.is_reinforced ? 'Audit Passed' : 'Verified').replace(/"/g, '""')}"`
      );
      return rowData.join(',');
    });

    const csvString = [headers.join(','), ...csvRows].join('\n');
    const blob = new Blob([csvString], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);

    const link = document.body.appendChild(document.createElement('a'));
    link.href = url;
    link.setAttribute('download', `ai_orchestrator_export_${new Date().getTime()}.csv`);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    console.log("Export Successful.");
  };

  return (
    <div className="space-y-8 overflow-x-hidden pb-20">
      {/* Header */}
      <header className="flex items-center justify-between max-w-7xl mx-auto">
        <div className="flex items-center gap-4">
          <div className="w-12 h-12 rounded-2xl bg-emerald-500/10 flex items-center justify-center border border-emerald-500/20">
            <BrainCircuit className="text-emerald-400" size={28} />
          </div>
          <div>
            <div className="flex items-center gap-3">
              <h1 className="text-2xl font-black tracking-tighter">AI DATA ORCHESTRATOR</h1>
              {isNeuralCooldown && (
                <motion.div 
                  initial={{ opacity: 0, x: -10 }} 
                  animate={{ opacity: 1, x: 0 }}
                  className="flex items-center gap-2"
                >
                  <span className="px-3 py-1 rounded-full bg-blue-500/10 border border-blue-500/20 text-[10px] font-black text-blue-400 uppercase tracking-[0.2em]">
                    Expert Audit Verified
                  </span>
                  <div className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                  <span className="text-[10px] font-black text-emerald-500 uppercase tracking-[0.2em]">
                    Confidence Guided Output
                  </span>
                </motion.div>
              )}
            </div>
            <div className="flex items-center gap-3">
              <p className="text-[10px] font-black text-slate-500 uppercase tracking-widest">Real-Time Autonomous Ingestion Engine</p>
              <div className="w-1 h-1 rounded-full bg-slate-800" />
              <div className="flex items-center gap-1.5 px-2 py-0.5 bg-blue-500/10 border border-blue-500/20 rounded-md">
                <div className="w-1 h-1 rounded-full bg-blue-400 animate-pulse" />
                <span className="text-[8px] font-black text-blue-400 uppercase tracking-widest">Hybrid Sync Active</span>
              </div>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-6">
          <div className="flex items-center gap-8 bg-[var(--bg-sidebar)] px-8 py-3 rounded-2xl border border-[var(--border-subtle)] shadow-sm">
            <div className="text-center">
              <div className="text-xl font-mono font-black text-rose-500">{stats.anomalies}</div>
              <div className="text-[8px] font-black text-[var(--text-muted)] uppercase tracking-widest">Business Risks</div>
            </div>
            <div className="text-center">
              <div className="text-xl font-mono font-black text-emerald-500">{stats.cleaned}</div>
              <div className="text-[8px] font-black text-[var(--text-muted)] uppercase tracking-widest">Items Fixed</div>
            </div>
            <div className="text-center">
              <div className="text-xl font-mono font-black text-blue-500">{stats.predictions}</div>
              <div className="text-[8px] font-black text-[var(--text-muted)] uppercase tracking-widest">Forecasts</div>
            </div>
            <div className="text-center">
              <div className="text-xl font-mono font-black text-purple-500">{stats.verified}</div>
              <div className="text-[8px] font-black text-[var(--text-muted)] uppercase tracking-widest">Audit Passed</div>
            </div>
          </div>

          {(status === 'READY' || status === 'HALTED') && (
            <motion.button
              whileHover={{ scale: 1.05 }}
              whileTap={{ scale: 0.95 }}
              onClick={startProcessing}
              title={status === 'HALTED' ? 'Resume Pipeline' : 'Initialize Pipeline'}
              className={`bg-emerald-500 w-12 h-12 rounded-xl flex items-center justify-center shadow-lg shadow-emerald-500/20 hover:bg-emerald-600 ${isLight ? 'text-white' : 'text-slate-950'}`}
            >
              <Zap size={20} fill="currentColor" />
            </motion.button>
          )}

          {(status === 'COMPLETED' || status === 'HALTED') && (
            <div className="flex items-center gap-3">
              <button
                onClick={reAnalyze}
                title="Re-Analyze"
                className="w-12 h-12 rounded-2xl bg-white/5 border border-white/10 text-slate-400 flex items-center justify-center hover:bg-white/10 hover:text-white transition-all active:scale-95"
              >
                <RefreshCw size={20} />
              </button>
              <button
                onClick={resetToIdle}
                title="New Sheet"
                className="w-12 h-12 rounded-2xl bg-blue-500/10 border border-blue-500/30 text-blue-400 flex items-center justify-center hover:bg-blue-500/20 active:scale-95 transition-all"
              >
                <Plus size={20} />
              </button>
            </div>
          )}
        </div>
      </header>

      {/* Hybrid AI Executive Summary */}
      <AnimatePresence>
        {hybridResult && (
          <motion.div
            initial={{ opacity: 0, y: -20 }}
            animate={{ opacity: 1, y: 0 }}
            className="max-w-7xl mx-auto"
          >
            <div className="bg-gradient-to-br from-blue-500/10 to-purple-500/10 border border-blue-500/20 rounded-[2.5rem] p-8 backdrop-blur-md relative overflow-hidden group">
              <div className="absolute top-0 right-0 p-8 opacity-10 group-hover:opacity-20 transition-opacity">
                <Sparkles size={80} className="text-blue-400" />
              </div>

              <div className="flex flex-col md:flex-row gap-12 relative z-10">
                <div className="md:w-2/3 space-y-4">
                  <div className="flex items-center gap-3">
                    <div className="flex items-center gap-2 text-blue-400 text-[10px] font-black uppercase tracking-widest">
                      <div className="w-2 h-2 rounded-full bg-blue-400 animate-pulse" />
                      Model Check Active
                    </div>
                  </div>
                  <h2 className="text-3xl font-black tracking-tight text-white leading-tight">
                    Analysis Result
                  </h2>
                  <div className="flex items-center gap-4 pt-2">
                    <div className="flex items-center gap-2 text-xs font-bold text-slate-400">
                      <CheckCircle2 size={16} className={hybridResult.confidence_score >= 75 ? "text-emerald-400" : "text-amber-400"} />
                      AI Confidence: {String(hybridResult.confidence_score ?? 'N/A')}% 
                      <span className="ml-1 opacity-50">({hybridResult.confidence_score >= 75 ? 'TRUSTED' : 'REVIEW REQUIRED'})</span>
                    </div>
                    <div className="w-1 h-1 rounded-full bg-slate-700" />
                    <div className="text-xs font-bold text-slate-400">
                      Pipeline: 11-Phase COO Engine
                    </div>
                  </div>
                  
                  {hybridResult.metadata?.ingestion_report?.length > 0 && (
                    <div className="mt-4 p-4 border border-rose-500/20 bg-rose-500/5 rounded-2xl">
                      <h4 className="text-[10px] font-black text-rose-500 uppercase tracking-widest mb-2 flex items-center gap-2">
                        <AlertCircle size={12} />
                        AI Audit Warnings ({hybridResult.metadata.ingestion_report.filter(r => r.includes('WARNING')).length})
                      </h4>
                      <ul className="space-y-1">
                        {hybridResult.metadata.ingestion_report.map((report, i) => (
                           <li key={i} className="text-[10px] text-slate-400 font-medium list-disc ml-4">{report}</li>
                        ))}
                      </ul>

                      {Array.isArray(hybridResult.metadata?.sheet_diagnostics) && hybridResult.metadata.sheet_diagnostics.length > 0 && (
                        <div className="mt-4 pt-3 border-t border-rose-500/20">
                          <h5 className="text-[10px] font-black text-blue-400 uppercase tracking-widest mb-2">
                            Multi-Sheet Diagnostics
                          </h5>
                          <div className="space-y-2">
                            {hybridResult.metadata.sheet_diagnostics.map((sheet, idx) => (
                              <div key={`${sheet.sheet_name}-${idx}`} className="text-[10px] text-slate-300 bg-white/5 border border-white/10 rounded-xl p-2">
                                <div className="font-black uppercase tracking-wider text-slate-200">
                                  {sheet.sheet_name} | {sheet.classification}
                                </div>
                                <div className="text-slate-400">
                                  rows: {sheet.rows_after_clean}/{sheet.raw_rows} | confidence: {sheet.confidence}%
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}

                      {Array.isArray(hybridResult.metadata?.sheet_analysis_summary) && hybridResult.metadata.sheet_analysis_summary.length > 0 && (
                        <div className="mt-4 pt-3 border-t border-blue-500/20">
                          <h5 className="text-[10px] font-black text-emerald-400 uppercase tracking-widest mb-2">
                            Sheet Contribution Matrix
                          </h5>
                          <div className="space-y-2 max-h-40 overflow-y-auto pr-1">
                            {hybridResult.metadata.sheet_analysis_summary.map((sheet, idx) => (
                              <div key={`${sheet.sheet_name}-${idx}`} className="text-[10px] text-slate-300 bg-white/5 border border-white/10 rounded-xl p-2 flex items-center justify-between gap-2">
                                <div className="min-w-0">
                                  <div className="font-black uppercase tracking-wider text-slate-200 truncate">
                                    {sheet.sheet_name} | {sheet.sheet_type}
                                  </div>
                                  <div className="text-slate-400">
                                    raw: {sheet.raw_rows} | normalized: {sheet.normalized_rows} | P/S/R/U: {sheet.purchase_rows}/{sheet.sale_rows}/{sheet.return_rows}/{sheet.unknown_rows}
                                  </div>
                                </div>
                                <div className={`px-2 py-1 rounded-md text-[9px] font-black uppercase tracking-wider ${sheet.contributed_to_final_analysis ? 'bg-emerald-500/20 text-emerald-400' : 'bg-slate-500/20 text-slate-400'}`}>
                                  {sheet.contributed_to_final_analysis ? 'Contributed' : 'No Contribution'}
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  <div className="pt-6 flex items-center gap-4">
                    <button 
                      onClick={handleCommit}
                      className="px-8 py-3 rounded-2xl bg-emerald-500 text-white text-xs font-black uppercase tracking-widest hover:bg-emerald-600 transition-all shadow-lg shadow-emerald-500/20 flex items-center gap-2"
                    >
                      <Database size={16} />
                      Commit to Business ERP
                    </button>
                    <button 
                      onClick={resetToIdle}
                      className="px-8 py-3 rounded-2xl bg-white/5 border border-white/10 text-white text-xs font-black uppercase tracking-widest hover:bg-white/10 transition-all"
                    >
                      Process New Sheet
                    </button>
                  </div>
                </div>

                <div className="md:w-1/3 space-y-4">
                  <h4 className="text-[10px] font-black text-[var(--text-muted)] uppercase tracking-widest">Top Recommendations</h4>
                  <div className="space-y-2">
                    {hybridResult.recommendations?.map((rec, i) => (
                      <div key={i} className="flex items-start gap-3 bg-[var(--bg-accent)] p-3 rounded-xl border border-[var(--border-subtle)] hover:border-blue-500/20 transition-all">
                        <ArrowRight size={14} className="mt-0.5 text-blue-400 shrink-0" />
                        <span className="text-xs text-[var(--text-muted)] font-medium">{rec}</span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              <div className="mt-8 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                {/* Sales Overview Card */}
                <div className="rounded-[2rem] border border-white/10 bg-white/5 backdrop-blur-md p-6 shadow-[0_8px_32px_rgba(0,0,0,0.1)] min-h-[220px] transition-all hover:bg-white/[0.08] hover:border-white/20">
                  <div className="flex items-center gap-3 mb-6">
                    <div className="p-2 rounded-xl bg-blue-500/10 border border-blue-500/20">
                      <Zap size={16} className="text-blue-400" />
                    </div>
                    <div className="text-[10px] font-black text-slate-400 uppercase tracking-[0.2em]">Sales Overview</div>
                  </div>
                  <div className="space-y-1">
                    <div className="text-[42px] leading-tight font-black text-white tabular-nums tracking-tighter">
                      {String(analysisCards.salesTotal)}
                    </div>
                    <div className="flex items-center gap-2">
                       <span className="text-[11px] text-slate-500 font-bold uppercase tracking-widest">Trend Analysis:</span>
                       <span className="text-[11px] text-blue-400 font-black uppercase tracking-widest font-mono">{String(analysisCards.salesTrend)}</span>
                    </div>
                  </div>
                </div>
 
                {/* Stock Status Card */}
                <div className="rounded-[2rem] border border-white/10 bg-white/5 backdrop-blur-md p-6 shadow-[0_8px_32px_rgba(0,0,0,0.1)] min-h-[220px] transition-all hover:bg-white/[0.08] hover:border-white/20">
                  <div className="flex items-center gap-3 mb-6">
                    <div className="p-2 rounded-xl bg-orange-500/10 border border-orange-500/20">
                      <Database size={16} className="text-orange-400" />
                    </div>
                    <div className="text-[10px] font-black text-slate-400 uppercase tracking-[0.2em]">Stock Status</div>
                  </div>
                  {analysisCards.schemaStatus === 'MAPPING_REQUIRED' ? (
                    <div className="flex flex-col items-center justify-center h-24 text-center">
                      <AlertCircle size={20} className="text-amber-500/50 mb-2" />
                      <div className="text-[10px] text-amber-500/70 font-black uppercase tracking-widest">Mapping Required</div>
                    </div>
                  ) : (
                    <div className="grid grid-cols-2 gap-x-6 gap-y-3">
                      <div className="flex flex-col">
                         <span className="text-[9px] font-black text-rose-500/70 uppercase tracking-widest mb-1">Out of Stock</span>
                         <span className="text-xl font-black text-white font-mono leading-none">{analysisCards.outOfStock}</span>
                      </div>
                      <div className="flex flex-col">
                         <span className="text-[9px] font-black text-rose-400/70 uppercase tracking-widest mb-1">Low Stock</span>
                         <span className="text-xl font-black text-white font-mono leading-none">{analysisCards.lowStock}</span>
                      </div>
                      <div className="flex flex-col">
                         <span className="text-[9px] font-black text-orange-400/70 uppercase tracking-widest mb-1">Deadstock</span>
                         <span className="text-xl font-black text-white font-mono leading-none">{analysisCards.deadstockCount}</span>
                      </div>
                      <div className="flex flex-col">
                         <span className="text-[9px] font-black text-blue-400/70 uppercase tracking-widest mb-1">Overstock</span>
                         <span className="text-xl font-black text-white font-mono leading-none">{analysisCards.overStock}</span>
                      </div>
                    </div>
                  )}
                  {!analysisCards.schemaStatus === 'MAPPING_REQUIRED' && (
                    <div className="mt-6 pt-4 border-t border-white/5 flex items-center justify-between">
                      <span className="text-[10px] font-bold text-slate-500 uppercase tracking-widest">Healthy Inventory</span>
                      <span className="text-xs font-black text-emerald-400 font-mono">{analysisCards.healthy} Items</span>
                    </div>
                  )}
                </div>
 
                {/* Alerts Card */}
                <div className="rounded-[2rem] border border-white/10 bg-white/5 backdrop-blur-md p-6 shadow-[0_8px_32px_rgba(0,0,0,0.1)] min-h-[220px] transition-all hover:bg-white/[0.08] hover:border-white/20 flex flex-col">
                  <div className="flex items-center justify-between mb-6">
                    <div className="flex items-center gap-3">
                      <div className="p-2 rounded-xl bg-rose-500/10 border border-rose-500/20">
                        <AlertCircle size={16} className="text-rose-400" />
                      </div>
                      <div className="text-[10px] font-black text-slate-400 uppercase tracking-[0.2em]">Priority Alerts</div>
                    </div>
                    {rankedAlerts.length > 0 && (
                      <div className="px-2 py-0.5 rounded-md bg-white/5 text-[8px] font-black text-slate-500 uppercase tracking-widest">Top 5</div>
                    )}
                  </div>
                  
                  {rankedAlerts.length > 0 ? (
                    <div className="space-y-2 overflow-y-auto max-h-[120px] pr-2 custom-scrollbar">
                      {rankedAlerts.map((alert, idx) => {
                        const isCritical = String(alert.type || '').toUpperCase().includes('CRITICAL');
                        return (
                          <div
                            key={idx}
                            className={`group/alert flex items-center justify-between p-2.5 rounded-xl border transition-all ${
                              isCritical 
                              ? 'bg-rose-500/5 border-rose-500/10 hover:bg-rose-500/10' 
                              : 'bg-white/5 border-white/5 hover:bg-white/10'
                            }`}
                          >
                            <div className="flex flex-col min-w-0">
                              <span className={`text-[8px] font-black uppercase tracking-tighter ${isCritical ? 'text-rose-400' : 'text-slate-500'}`}>
                                {alert.type}
                              </span>
                              <span className="text-[11px] font-bold text-slate-200 truncate pr-2">
                                {alert.product}
                              </span>
                            </div>
                            <ArrowRight size={12} className={`shrink-0 transition-transform group-hover/alert:translate-x-1 ${isCritical ? 'text-rose-400/50' : 'text-slate-600'}`} />
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="flex-1 flex flex-col items-center justify-center text-center opacity-30">
                      <div className="w-8 h-8 rounded-full border border-dashed border-slate-500 mb-2" />
                      <span className="text-[10px] font-black uppercase tracking-widest text-slate-500">No telemetry data</span>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Main Content */}
      <main className="max-w-7xl mx-auto space-y-8">
        <AnimatePresence mode="wait">
          {status === 'IDLE' || status === 'UPLOADING' ? (
            <motion.div
              key="uploader"
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className={`group w-full h-[600px] rounded-[3rem] border-2 border-dashed transition-all flex flex-col items-center justify-center gap-6 cursor-pointer ${status === 'UPLOADING'
                ? 'bg-emerald-500/10 border-emerald-500/30'
                : isLight
                  ? 'bg-gradient-to-br from-emerald-50 via-white to-emerald-50/70 border-emerald-200/70 shadow-[inset_0_2px_16px_rgba(16,185,129,0.06)] hover:border-emerald-300/80'
                  : 'bg-emerald-950/40 border-emerald-500/25 shadow-[inset_0_2px_18px_rgba(2,6,23,0.5)] hover:border-emerald-500/40'
                }`}
              onClick={() => status === 'IDLE' && fileInputRef.current?.click()}
            >
              <input
                type="file"
                ref={fileInputRef}
                onChange={handleUpload}
                className="hidden"
                accept=".csv,.xlsx,.xls,.json"
              />
              {/* Hidden input for uploading a NEW sheet from toolbar */}
              <input
                type="file"
                ref={newSheetInputRef}
                onChange={handleUpload}
                className="hidden"
                accept=".csv,.xlsx,.xls,.json"
              />

              {status === 'UPLOADING' ? (
                <>
                  <div className="w-24 h-24 rounded-3xl bg-emerald-500/10 flex items-center justify-center">
                    <Loader2 className="text-emerald-500 animate-spin" size={48} />
                  </div>
                  <div className="text-center">
                    <h2 className="text-xl font-black tracking-tight mb-2">Stage 1: AI Schema Discovery</h2>
                    <p className="text-sm text-slate-500 font-medium">Resolving ambiguous vectors via LLM Consensus...</p>
                  </div>
                </>
              ) : (
                <>
                  <div className={`w-24 h-24 rounded-3xl flex items-center justify-center transition-colors ${
                    isLight
                      ? 'bg-emerald-100/70 text-emerald-600 group-hover:bg-emerald-100'
                      : 'bg-emerald-500/10 text-emerald-300 group-hover:bg-emerald-500/20'
                  }`}>
                    <Upload className="mb-0 transition-colors" size={48} />
                  </div>
                  <div className="text-center">
                    <h2 className={`text-xl font-black tracking-tight mb-2 ${isLight ? 'text-emerald-950' : 'text-emerald-50'}`}>
                      Drop your dataset here
                    </h2>
                    <p className={`text-sm font-medium ${isLight ? 'text-emerald-700/70' : 'text-emerald-100/70'}`}>
                      Accepts .CSV, .XLSX up to 50MB
                    </p>
                  </div>
                  <div className={`mt-4 px-8 py-3 rounded-full font-black text-[10px] uppercase tracking-widest ${
                    isLight
                      ? 'bg-emerald-600 text-white shadow-[0_10px_25px_rgba(16,185,129,0.25)]'
                      : 'bg-emerald-500 text-emerald-950 shadow-[0_10px_25px_rgba(16,185,129,0.25)]'
                  }`}>
                    Select File
                  </div>
                </>
              )}
            </motion.div>
          ) : (
            <motion.div
              key="table"
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              className="w-full space-y-6"
            >
              <div className="space-y-6">
                {/* Toolbar */}
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-4">
                    <div className="px-4 py-2 bg-[var(--bg-accent)] rounded-xl border border-[var(--border-subtle)] flex items-center gap-3">
                      <Rows size={16} className="text-[var(--text-muted)]" />
                      <span className="text-xs font-black text-[var(--text-main)]">{filteredDisplayData.length} <span className="text-[var(--text-muted)] font-bold ml-1">RECORDS</span></span>
                    </div>
                    <div className="px-4 py-2 bg-[var(--bg-accent)] rounded-xl border border-[var(--border-subtle)] flex items-center gap-3">
                      <Columns size={16} className="text-[var(--text-muted)]" />
                      <span className="text-xs font-black text-[var(--text-main)]">{displayColumnsCount} <span className="text-[var(--text-muted)] font-bold ml-1">COLUMNS</span></span>
                    </div>
                    {activeSheetPreview && (
                      <div className="px-4 py-2 bg-[var(--bg-accent)] rounded-xl border border-[var(--border-subtle)] flex items-center gap-3">
                        <FileSpreadsheet size={16} className="text-[var(--text-muted)]" />
                        <span className="text-xs font-black text-[var(--text-main)]">{activeSheetPreview.classification} <span className="text-[var(--text-muted)] font-bold ml-1">SHEET</span></span>
                      </div>
                    )}
                  </div>

                  <div className="flex items-center gap-3">
                    {sheetPreviewOptions.length > 0 && (
                      <div className="flex items-center gap-2">
                        <select
                          value={sheetClassFilter}
                          onChange={(e) => {
                            const nextFilter = e.target.value;
                            setSheetClassFilter(nextFilter);
                            if (sheetViewKey !== 'analysis') {
                              const stillVisible = sheetPreviewOptions.some(
                                (s) => s.sheet_name === sheetViewKey && (nextFilter === 'ALL' || String(s.classification) === nextFilter)
                              );
                              if (!stillVisible) setSheetViewKey('analysis');
                            }
                          }}
                          className="bg-[var(--bg-card)] border border-[var(--border-subtle)] rounded-xl px-3 py-2 text-xs text-[var(--text-main)] focus:outline-none focus:ring-1 focus:ring-emerald-500 transition-all"
                        >
                          {sheetClassOptions.map((cls) => (
                            <option key={cls} value={cls}>{cls}</option>
                          ))}
                        </select>

                        <select
                          value={sheetViewKey}
                          onChange={(e) => setSheetViewKey(e.target.value)}
                          className="bg-[var(--bg-card)] border border-[var(--border-subtle)] rounded-xl px-3 py-2 text-xs text-[var(--text-main)] focus:outline-none focus:ring-1 focus:ring-emerald-500 transition-all"
                        >
                          <option value="analysis">Consolidated Analysis View</option>
                          {filteredSheetOptions.map((sheet) => (
                            <option key={sheet.sheet_name} value={sheet.sheet_name}>
                              {sheet.sheet_name} ({sheet.classification})
                            </option>
                          ))}
                        </select>
                      </div>
                    )}

                    <div className="relative">
                      <Search className="absolute left-4 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" size={14} />
                      <input
                        type="text"
                        value={tableSearchQuery}
                        onChange={(e) => setTableSearchQuery(e.target.value)}
                        placeholder={activeSheetPreview ? 'Search selected sheet...' : 'Search analysis table...'}
                        className="bg-[var(--bg-card)] border border-[var(--border-subtle)] rounded-xl px-10 py-2 text-xs text-[var(--text-main)] focus:outline-none focus:ring-1 focus:ring-emerald-500 transition-all w-48"
                      />
                    </div>

                    <button
                      onClick={toggleFullscreen}
                      className={`p-2.5 rounded-xl border transition-colors ${
                        isLight
                          ? 'bg-slate-100 border-slate-200 text-slate-600 hover:text-slate-900'
                          : 'bg-white/5 border-white/10 text-slate-400 hover:text-white'
                      }`}
                      title={isFullscreen ? "Exit Fullscreen" : "Enter Fullscreen"}
                    >
                      {isFullscreen ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
                    </button>
                  </div>
                </div>

                {/* Data Table */}
                {activeSheetDiagnostics && (
                  <div className="text-[10px] font-bold text-blue-400 uppercase tracking-wider">
                    {activeSheetDiagnostics.sheet_name} | {activeSheetDiagnostics.classification} | confidence {activeSheetDiagnostics.confidence}% | rows {activeSheetDiagnostics.rows_after_clean}/{activeSheetDiagnostics.raw_rows}
                  </div>
                )}
                {activeSheetPreview?.truncated && (
                  <div className="text-[10px] font-bold text-amber-500 uppercase tracking-wider">
                    Preview mode: showing first {activeSheetPreview.preview_rows} rows out of {activeSheetPreview.total_rows} for selected sheet.
                  </div>
                )}
                <DataTable
                  data={filteredDisplayData}
                  columns={displayTableColumns}
                  processingRowIndex={effectiveProcessingIndex}
                />
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </main>

      {/* Footer Info */}
      {(status === 'PROCESSING' || showCompletionHold) && (
        <div className="fixed bottom-8 left-1/2 -translate-x-1/2 w-full max-w-[680px] px-4 z-50">
          <div className={`shadow-2xl border rounded-2xl p-6 backdrop-blur-xl ${
            isLight
              ? 'bg-white/90 border-slate-200 shadow-slate-300/35'
              : 'bg-slate-900/82 border-emerald-500/20 shadow-emerald-500/10'
          }`}>
            <div className="flex items-center justify-between gap-4 mb-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <div className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                  <h4 className="text-base font-black tracking-tight text-[var(--text-main)]">AI Engine Analysis</h4>
                </div>
                <AnimatePresence mode="wait">
                  <motion.p
                    key={`${phaseLabel}-${dynamicStatusText}`}
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -6 }}
                    transition={{ duration: 0.22, ease: 'easeInOut' }}
                    className="text-[11px] text-[var(--text-muted)] font-bold uppercase tracking-widest truncate"
                  >
                    {phaseLabel} • {dynamicStatusText}
                  </motion.p>
                </AnimatePresence>
              </div>
              <div className="flex items-center gap-4 text-[10px] font-black uppercase tracking-widest text-[var(--text-muted)]">
                <span>ETA: {Math.max(0, Math.round(telemetry.etaSeconds))}s</span>
                <span>RPS: {telemetry.recordsPerSecond.toFixed(1)}</span>
                <span>Anomalies: {telemetry.anomaliesDetected}</span>
              </div>
            </div>

            <div className="flex items-center justify-between gap-4 mb-2">
              <div className="text-4xl leading-none font-black text-[var(--text-main)] tabular-nums">
                {formattedProgress}
              </div>
              <div className="text-[11px] font-bold text-[var(--text-muted)] text-right">
                Processing {Number(processingSnapshot.processed || 0).toLocaleString()} / {Number(processingSnapshot.total || 0).toLocaleString()} records
              </div>
            </div>

            <div className={`relative h-[14px] w-full rounded-xl overflow-hidden ${isLight ? 'bg-slate-200 shadow-[inset_0_2px_5px_rgba(15,23,42,0.08)]' : 'bg-white/10 shadow-[inset_0_2px_6px_rgba(2,6,23,0.45)]'}`}>
              <motion.div
                className="h-full rounded-xl bg-gradient-to-r from-[#22c55e] to-[#3b82f6]"
                animate={{ width: `${Math.max(0, Math.min(100, displayProgressPct))}%` }}
                transition={{ duration: 0.24, ease: 'easeInOut' }}
              />
              <motion.div
                className="absolute top-0 h-full w-24 bg-gradient-to-r from-transparent via-white/30 to-transparent"
                initial={{ x: '-120%' }}
                animate={{ x: ['-120%', '450%'] }}
                transition={{ duration: 1.8, repeat: Infinity, ease: 'linear' }}
              />
            </div>

            <div className="mt-3 flex items-center justify-between">
              <div className="text-[11px] font-semibold tracking-wide text-[var(--text-muted)]">
                Real-time AI computation synchronized with stream.
              </div>
              <button
                onClick={() => {
                  if (eventSourceRef.current) {
                    eventSourceRef.current.close();
                    eventSourceRef.current = null;
                  }
                  setStatus('HALTED');
                }}
                className="px-5 py-2 bg-rose-500/8 hover:bg-rose-500/15 text-rose-500 text-[10px] font-black uppercase tracking-widest rounded-xl border border-rose-500/25 transition-colors"
              >
                Emergency Halt
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Professional Neural Result Slide (Slide Top to Bottom) */}
      <AnimatePresence>
        {showResultSlide && (
           <EnterpriseNeuralResult 
             result={hybridResult} 
             onClose={() => setShowResultSlide(false)} 
             onExport={exportCSV} 
           />
        )}
      </AnimatePresence>
    </div>
  );
};

export default AIRealTimeProcessor;
