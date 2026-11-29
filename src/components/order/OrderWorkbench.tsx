'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { formatDeliveryDateDisplay } from '@/lib/dates';
import type {
  AppliedExtractionDraft,
  BasketIssue,
  CustomerRecord,
  ProductRecord,
  ProposedDraftLine,
} from '@/lib/intelligence/resolver';
import { formatInrPaise, MAX_LINE_QUANTITY, MAX_ORDER_LINES } from '@/lib/money';
import { resolveProductUnitConversion } from '@/lib/normalize';
import type { PreviewLineView, PreviewResult } from '@/lib/orders/preview';
import { CloseIcon, ErrorCircleIcon, InfoCircleIcon } from '../AlertIcons';
import { WisprHelpModal } from './WisprHelpModal';

interface OrderWorkbenchProps {
  workspaceName: string;
  initialCustomers: CustomerRecord[];
  initialProducts: ProductRecord[];
}

type DraftStage = 'capture' | 'extracting' | 'review' | 'saving';

interface LocalBlockingIssue {
  id: string;
  targetId: string;
  message: string;
}

const SAMPLE_UTTERANCES = [
  {
    label: 'Golden English basket',
    text: 'Sharma Traders, two bottles of Coke 750 and three packs of neem sabun. Usual discount. Deliver tomorrow before ten AM.',
  },
  {
    label: 'Hinglish correction',
    text: 'Gupta Stores East Market, pachaas packet neem sabun, kal subah bhej dena.',
  },
  {
    label: 'Hindi Devanagari',
    text: 'शर्मा ट्रेडर्स, तीन पैक नीम साबुन और दो बोतल क्लासिक 750।',
  },
];

interface ExtractionMetaBanner {
  providerUsed: 'gemini' | 'local';
  fallbackUsed: boolean;
  fallbackReason: string | null;
  model: string;
  elapsedMs: number;
}

function mergeDisplayLineIssues(
  lineIssues: ProposedDraftLine['issues'],
  serverIssues: PreviewLineView['issues'] | undefined,
  quantity: number | null,
): Array<{ code: string; message: string }> {
  const byCode = new Map<string, string>();
  for (const li of lineIssues) {
    if (!byCode.has(li.code)) {
      byCode.set(li.code, li.message);
    }
  }
  if (serverIssues) {
    for (const si of serverIssues) {
      // Keep the client's specific spoken-unit mismatch explanation if already present.
      if (si.code === 'INCOMPATIBLE_UNIT' && byCode.has('INCOMPATIBLE_UNIT')) {
        continue;
      }
      byCode.set(si.code, si.message);
    }
  }
  if (byCode.has('INCOMPATIBLE_UNIT') && quantity === null) {
    byCode.delete('INVALID_QUANTITY');
    byCode.delete('MISSING_QUANTITY');
  }
  return Array.from(byCode.entries()).map(([code, message]) => ({ code, message }));
}

export function OrderWorkbench({
  workspaceName,
  initialCustomers,
  initialProducts,
}: OrderWorkbenchProps) {
  const router = useRouter();

  const [draftId, setDraftId] = useState<string>(() => crypto.randomUUID());
  const [stage, setStage] = useState<DraftStage>('capture');
  const [utterance, setUtterance] = useState('');
  const [captureError, setCaptureError] = useState<string | null>(null);
  const [helpOpen, setHelpOpen] = useState(false);

  // Draft business state
  const [inReview, setInReview] = useState(false);
  const [selectedCustomerId, setSelectedCustomerId] = useState<string | null>(null);
  const [customerCandidates, setCustomerCandidates] = useState<CustomerRecord[]>(initialCustomers);
  const [customerSearchQuery, setCustomerSearchQuery] = useState('');
  const [showCustomerSearch, setShowCustomerSearch] = useState(false);
  const [extractedCustomerName, setExtractedCustomerName] = useState<string | null>(null);
  const [addCustomerOpen, setAddCustomerOpen] = useState(false);
  const [newCustName, setNewCustName] = useState('');
  const [newCustLocality, setNewCustLocality] = useState('');
  const [newCustAddress, setNewCustAddress] = useState('');
  const [newCustDiscountPct, setNewCustDiscountPct] = useState('0');
  const [newCustBusy, setNewCustBusy] = useState(false);
  const [newCustError, setNewCustError] = useState<string | null>(null);
  const [newCustExactDuplicate, setNewCustExactDuplicate] = useState<CustomerRecord | null>(null);
  const [newCustPotentialDuplicates, setNewCustPotentialDuplicates] = useState<CustomerRecord[]>([]);

  const [lines, setLines] = useState<ProposedDraftLine[]>([]);
  const [activeCorrectionIndex, setActiveCorrectionIndex] = useState<number | null>(null);
  const [correctionText, setCorrectionText] = useState('');
  const [correctionBusy, setCorrectionBusy] = useState(false);
  const [correctionError, setCorrectionError] = useState<string | null>(null);

  const [rowSearchOpen, setRowSearchOpen] = useState<Record<string, boolean>>({});
  const [rowSearchQueries, setRowSearchQueries] = useState<Record<string, string>>({});
  const [rowSearchResults, setRowSearchResults] = useState<Record<string, ProductRecord[]>>({});

  const [deliveryDate, setDeliveryDate] = useState<string>('');
  const [deliveryDateText, setDeliveryDateText] = useState<string | null>(null);
  const [dateNeedsConfirmation, setDateNeedsConfirmation] = useState(false);
  const [deliveryTimeText, setDeliveryTimeText] = useState<string>('');
  const [timeNeedsAmPm, setTimeNeedsAmPm] = useState(false);
  const [deliveryAddress, setDeliveryAddress] = useState<string>('');
  const [notes, setNotes] = useState<string>('');
  const [discountRequest, setDiscountRequest] = useState<'none' | 'usual' | 'other'>('none');
  const [basketIssues, setBasketIssues] = useState<BasketIssue[]>([]);
  const [extractionMeta, setExtractionMeta] = useState<ExtractionMetaBanner | null>(null);
  const [customerConfidence, setCustomerConfidence] = useState<number | null>(null);

  // Server preview + confirm state
  const [preview, setPreview] = useState<PreviewResult | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [confirmError, setConfirmError] = useState<{
    message: string;
    uncertain: boolean;
    existingOrderId?: string;
    staleComparison?: string;
  } | null>(null);
  const [lastConfirmToken, setLastConfirmToken] = useState<string | null>(null);
  const [liveTotalAnnouncement, setLiveTotalAnnouncement] = useState('');

  // Refs for focus management & out-of-order race safety
  const instructionRef = useRef<HTMLTextAreaElement | null>(null);
  const correctionInputRef = useRef<HTMLInputElement | null>(null);
  const newCustomerNameRef = useRef<HTMLInputElement | null>(null);
  const newCustomerLocalityRef = useRef<HTMLInputElement | null>(null);
  const extractRevisionRef = useRef(0);
  const previewRevisionRef = useRef(0);
  const previewAbortRef = useRef<AbortController | null>(null);

  const productById = useMemo(() => {
    const map = new Map<string, ProductRecord>();
    for (const p of initialProducts) map.set(p.id, p);
    for (const list of Object.values(rowSearchResults)) {
      for (const p of list) map.set(p.id, p);
    }
    return map;
  }, [initialProducts, rowSearchResults]);

  const selectedCustomer = useMemo(
    () => customerCandidates.find((c) => c.id === selectedCustomerId) ?? null,
    [customerCandidates, selectedCustomerId],
  );

  // Warn before abandoning unsaved draft edits
  const isDirty = utterance.trim().length > 0 || inReview;
  useEffect(() => {
    if (!isDirty) return;
    const handler = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [isDirty]);

  const runServerPreview = useCallback(
    async (params: {
      currentDraftId: string;
      customerId: string | null;
      discountReq: 'none' | 'usual' | 'other';
      delivDate: string;
      delivTime: string;
      delivAddr: string;
      orderNotes: string;
      draftLines: ProposedDraftLine[];
    }) => {
      const rev = ++previewRevisionRef.current;
      previewAbortRef.current?.abort();
      const abortController = new AbortController();
      previewAbortRef.current = abortController;
      setPreviewLoading(true);
      setPreviewError(null);

      try {
        const res = await fetch('/api/preview', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: abortController.signal,
          body: JSON.stringify({
            draftId: params.currentDraftId,
            customerId: params.customerId,
            discountRequest: params.discountReq,
            deliveryDate: params.delivDate.trim() || null,
            deliveryTimeText: params.delivTime.trim() || null,
            deliveryAddress: params.delivAddr.trim() || null,
            notes: params.orderNotes.trim() || null,
            lines: params.draftLines.map((l) => ({
              clientLineId: l.clientLineId,
              productId: l.productId,
              quantity: l.quantity,
              unitText: l.unitText,
            })),
          }),
        });

        if (rev !== previewRevisionRef.current) return null;

        if (res.status === 401) {
          router.push(`/signin?next=${encodeURIComponent('/orders/new')}`);
          return null;
        }

        const data = (await res.json()) as {
          preview?: PreviewResult;
          error?: { message?: string };
        };

        if (!data.preview) {
          setPreviewError(data.error?.message ?? 'Unable to price this order right now.');
          return null;
        }

        setPreview(data.preview);
        if (data.preview.totalPaise) {
          setLiveTotalAnnouncement(
            `Order total updated to ${formatInrPaise(data.preview.totalPaise)}`,
          );
        }
        return data.preview;
      } catch {
        if (rev === previewRevisionRef.current) {
          setPreviewError('Connection error while checking prices and stock.');
        }
        return null;
      } finally {
        if (rev === previewRevisionRef.current) {
          setPreviewLoading(false);
        }
      }
    },
    [router],
  );

  // Trigger server preview automatically whenever reviewed draft fields change
  useEffect(() => {
    if (!inReview) return;
    // Invalidate prior token immediately on any edit
    setPreview((prev) =>
      prev ? { ...prev, valid: false, token: null, reviewedDigest: null } : prev,
    );
    setConfirmError(null);

    const timer = setTimeout(() => {
      void runServerPreview({
        currentDraftId: draftId,
        customerId: selectedCustomerId,
        discountReq: discountRequest,
        delivDate: deliveryDate,
        delivTime: deliveryTimeText,
        delivAddr: deliveryAddress,
        orderNotes: notes,
        draftLines: lines,
      });
    }, 150);

    return () => clearTimeout(timer);
  }, [
    inReview,
    draftId,
    selectedCustomerId,
    discountRequest,
    deliveryDate,
    deliveryTimeText,
    deliveryAddress,
    notes,
    lines,
    runServerPreview,
  ]);

  function applyServerDraftToState(
    applied: AppliedExtractionDraft,
    meta?: ExtractionMetaBanner | null,
  ) {
    setBasketIssues(applied.basketIssues);
    if (meta !== undefined) {
      setExtractionMeta(meta);
    }
    if (applied.unsupported) {
      setCaptureError(applied.unsupportedReason ?? 'Unsupported command.');
      return;
    }

    if (applied.customerResolution?.customer) {
      const c = applied.customerResolution.customer;
      setSelectedCustomerId(c.id);
      setCustomerConfidence(applied.customerResolution.confidenceScore ?? null);
      setExtractedCustomerName(null);
      setAddCustomerOpen(false);
      setDeliveryAddress(applied.deliveryAddress ?? c.defaultAddress ?? '');
    } else if (applied.customerResolution) {
      setSelectedCustomerId(null);
      setCustomerConfidence(applied.customerResolution.confidenceScore ?? null);
      setExtractedCustomerName(applied.customerResolution.extractedCustomerText ?? null);
      setAddCustomerOpen(false);
      setNewCustError(null);
      setNewCustExactDuplicate(null);
      setNewCustPotentialDuplicates([]);
      if (applied.customerResolution.candidates.length > 0) {
        setCustomerCandidates((prev) => {
          const map = new Map(prev.map((x) => [x.id, x]));
          for (const cand of applied.customerResolution!.candidates) {
            map.set(cand.id, cand);
          }
          return Array.from(map.values());
        });
      }
      setDeliveryAddress(applied.deliveryAddress ?? '');
    }

    setLines(applied.lines);
    setDeliveryDate(applied.deliveryDate ?? '');
    setDeliveryDateText(applied.deliveryDateText);
    setDateNeedsConfirmation(
      applied.basketIssues.some((i) => i.code === 'DELIVERY_DATE_REVIEW'),
    );
    setDeliveryTimeText(applied.deliveryTimeText ?? '');
    setTimeNeedsAmPm(applied.basketIssues.some((i) => i.code === 'DELIVERY_TIME_AMPM'));
    setNotes(applied.notes ?? '');
    setDiscountRequest(applied.discountRequest);
    setInReview(true);
  }

  async function handleReviewOrder() {
    setCaptureError(null);
    setConfirmError(null);

    const trimmed = utterance.trim();
    if (!trimmed) {
      setCaptureError('Enter or dictate an order instruction before reviewing.');
      instructionRef.current?.focus();
      return;
    }

    const reqRev = ++extractRevisionRef.current;
    setStage('extracting');

    try {
      const res = await fetch('/api/extract', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          draftId,
          text: trimmed,
        }),
      });

      // Ignore out-of-order responses
      if (reqRev !== extractRevisionRef.current) return;

      if (res.status === 401) {
        router.push(`/signin?next=${encodeURIComponent('/orders/new')}`);
        return;
      }

      const data = (await res.json()) as {
        draft?: AppliedExtractionDraft;
        meta?: ExtractionMetaBanner;
        error?: { message?: string };
      };

      if (!res.ok || !data.draft) {
        setStage('capture');
        setCaptureError(
          data.error?.message ?? 'Extraction failed. Retry or enter items manually.',
        );
        return;
      }

      if (data.draft.unsupported) {
        setStage('capture');
        setCaptureError(data.draft.unsupportedReason ?? 'Unsupported instruction.');
        return;
      }

      applyServerDraftToState(data.draft, data.meta ?? null);
      setStage('review');
    } catch {
      if (reqRev === extractRevisionRef.current) {
        setStage('capture');
        setCaptureError(
          'Could not reach order extraction service. Retry or enter items manually.',
        );
      }
    }
  }

  function handleEnterManually() {
    setCaptureError(null);
    setConfirmError(null);
    setInReview(true);
    setStage('review');
    if (lines.length === 0) {
      setLines([
        {
          clientLineId: `manual-${Date.now()}`,
          originalMention: 'Manual entry',
          productText: '',
          variantText: null,
          quantityText: null,
          unitText: null,
          productId: null,
          sku: null,
          name: null,
          variantLabel: null,
          sellUnit: null,
          unitPricePaise: null,
          onHand: null,
          quantity: 1,
          candidates: [],
          issues: [{ code: 'UNKNOWN_PRODUCT', message: 'Choose a product from catalogue.' }],
        },
      ]);
    }
  }

  async function handleApplyRowCorrection(rowIdx: number) {
    setCorrectionError(null);
    const trimmed = correctionText.trim();
    if (!trimmed) {
      setCorrectionError('Dictate or type a correction for this row.');
      correctionInputRef.current?.focus();
      return;
    }

    const reqRev = ++extractRevisionRef.current;
    setCorrectionBusy(true);

    try {
      const res = await fetch('/api/extract', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          draftId,
          text: trimmed,
          activeRowIndex: rowIdx,
          existingDraft: {
            customerId: selectedCustomerId,
            customerName: selectedCustomer?.name ?? null,
            deliveryDate: deliveryDate || null,
            deliveryDateText,
            deliveryTimeText: deliveryTimeText || null,
            deliveryAddress: deliveryAddress || null,
            notes: notes || null,
            discountRequest,
            lines,
          },
        }),
      });

      if (reqRev !== extractRevisionRef.current) return;

      if (res.status === 401) {
        router.push(`/signin?next=${encodeURIComponent('/orders/new')}`);
        return;
      }

      const data = (await res.json()) as {
        draft?: AppliedExtractionDraft;
        meta?: ExtractionMetaBanner;
        error?: { message?: string };
      };

      if (!res.ok || !data.draft) {
        setCorrectionError(
          data.error?.message ?? 'Could not apply correction. Select the item manually.',
        );
        return;
      }

      if (data.draft.unsupported) {
        setCorrectionError(data.draft.unsupportedReason ?? 'Unsupported correction.');
        return;
      }

      applyServerDraftToState(data.draft, data.meta ?? null);
      setCorrectionText('');
      setActiveCorrectionIndex(null);
    } catch {
      if (reqRev === extractRevisionRef.current) {
        setCorrectionError('Connection error applying correction. Select item manually.');
      }
    } finally {
      if (reqRev === extractRevisionRef.current) {
        setCorrectionBusy(false);
      }
    }
  }

  function selectProductForRow(rowIndex: number, product: ProductRecord) {
    setLines((prev) =>
      prev.map((line, idx) => {
        if (idx !== rowIndex) return line;

        let nextQuantity = line.quantity;
        let nextUnitText: string | null = product.sellUnit;
        let nextIssues: ProposedDraftLine['issues'] = [];
        let nextUnitConversion: ProposedDraftLine['unitConversion'] | undefined;

        if (line.unitText && line.quantityText?.trim()) {
          const conv = resolveProductUnitConversion({
            quantityText: line.quantityText,
            parsedQuantity: line.quantity,
            unitText: line.unitText,
            sellUnit: product.sellUnit,
            variantLabel: product.variantLabel,
            productName: product.name,
          });
          if (conv?.status === 'exact') {
            nextQuantity = conv.quantity;
            nextUnitText = conv.sellUnit;
            if (conv.convertedFromLabel) {
              nextUnitConversion = {
                convertedFromLabel: conv.convertedFromLabel,
                packageDisplayLabel: product.variantLabel,
                suggestedQuantities: [],
              };
            }
          } else if (conv?.status === 'incompatible') {
            nextQuantity = null;
            nextUnitText = line.unitText;
            nextIssues = [{ code: 'INCOMPATIBLE_UNIT', message: conv.message }];
            nextUnitConversion = {
              packageDisplayLabel: conv.packageDisplayLabel,
              spokenMeasureLabel: conv.spokenMeasureLabel,
              suggestedQuantities: conv.suggestedQuantities,
            };
          }
        }

        if (nextQuantity === null && nextIssues.length === 0) {
          nextQuantity = 1;
        }

        return {
          ...line,
          productId: product.id,
          sku: product.sku,
          name: product.name,
          variantLabel: product.variantLabel,
          sellUnit: product.sellUnit,
          unitPricePaise: product.unitPricePaise,
          onHand: product.onHand,
          quantity: nextQuantity,
          unitText: nextUnitText,
          unitConversion: nextUnitConversion,
          issues: nextIssues,
        };
      }),
    );
    const key = lines[rowIndex]?.clientLineId;
    if (key) {
      setRowSearchOpen((prev) => ({ ...prev, [key]: false }));
    }
  }

  function applySellingUnitQuantity(rowIndex: number, quantity: number) {
    setLines((prev) =>
      prev.map((line, idx) => {
        if (idx !== rowIndex) return line;
        return {
          ...line,
          quantity,
          unitText: line.sellUnit ?? line.unitText,
          unitConversion: undefined,
          issues: line.issues.filter(
            (i) =>
              i.code !== 'INCOMPATIBLE_UNIT' &&
              i.code !== 'INVALID_QUANTITY' &&
              i.code !== 'MISSING_QUANTITY' &&
              i.code !== 'INSUFFICIENT_STOCK',
          ),
        };
      }),
    );
  }

  function updateRowQuantity(rowIndex: number, rawValue: string) {
    const parsed = rawValue.trim() === '' ? null : Number(rawValue);
    setLines((prev) =>
      prev.map((line, idx) => {
        if (idx !== rowIndex) return line;
        const nextQty =
          parsed !== null && Number.isInteger(parsed) && parsed >= 1 && parsed <= MAX_LINE_QUANTITY
            ? parsed
            : parsed !== null && Number.isFinite(parsed)
              ? Math.trunc(parsed)
              : null;
        return {
          ...line,
          quantity: nextQty,
          unitText: nextQty !== null && line.sellUnit ? line.sellUnit : line.unitText,
          unitConversion:
            nextQty !== null ? undefined : line.unitConversion,
          issues: line.issues.filter(
            (i) =>
              i.code !== 'INCOMPATIBLE_UNIT' &&
              i.code !== 'INVALID_QUANTITY' &&
              i.code !== 'MISSING_QUANTITY' &&
              i.code !== 'INSUFFICIENT_STOCK',
          ),
        };
      }),
    );
  }

  function addBlankRow() {
    if (lines.length >= MAX_ORDER_LINES) return;
    const clientLineId = `manual-${Date.now()}-${lines.length + 1}`;
    setLines((prev) => [
      ...prev,
      {
        clientLineId,
        originalMention: 'Added item',
        productText: '',
        variantText: null,
        quantityText: null,
        unitText: null,
        productId: null,
        sku: null,
        name: null,
        variantLabel: null,
        sellUnit: null,
        unitPricePaise: null,
        onHand: null,
        quantity: 1,
        candidates: [],
        issues: [{ code: 'UNKNOWN_PRODUCT', message: 'Choose a product.' }],
      },
    ]);
    setRowSearchOpen((prev) => ({ ...prev, [clientLineId]: true }));
  }

  function removeRow(rowIndex: number) {
    setLines((prev) => prev.filter((_, idx) => idx !== rowIndex));
    if (activeCorrectionIndex === rowIndex) {
      setActiveCorrectionIndex(null);
      setCorrectionText('');
    }
  }

  async function searchProductsForRow(clientLineId: string, q: string) {
    setRowSearchQueries((prev) => ({ ...prev, [clientLineId]: q }));
    try {
      const res = await fetch(`/api/products?q=${encodeURIComponent(q)}`, {
        cache: 'no-store',
      });
      if (!res.ok) return;
      const data = (await res.json()) as { items: ProductRecord[] };
      setRowSearchResults((prev) => ({ ...prev, [clientLineId]: data.items }));
    } catch {
      // Ignore transient typeahead network errors.
    }
  }

  async function searchCustomersInline(q: string) {
    setCustomerSearchQuery(q);
    try {
      const res = await fetch(`/api/customers?q=${encodeURIComponent(q)}`, {
        cache: 'no-store',
      });
      if (!res.ok) return;
      const data = (await res.json()) as { items: CustomerRecord[] };
      setCustomerCandidates(data.items);
    } catch {
      // Keep local candidates.
    }
  }

  function selectExistingCustomer(
    c: CustomerRecord,
    options?: { forceDefaultAddress?: boolean },
  ) {
    const prevDefaultAddress = selectedCustomer?.defaultAddress?.trim() ?? '';
    const nextDefaultAddress = c.defaultAddress?.trim() ?? '';

    setSelectedCustomerId(c.id);
    setCustomerConfidence(null);
    setCustomerCandidates((prev) => {
      if (prev.some((x) => x.id === c.id)) return prev;
      return [c, ...prev];
    });
    if (options?.forceDefaultAddress) {
      if (nextDefaultAddress) {
        setDeliveryAddress(nextDefaultAddress);
        setBasketIssues((prev) => prev.filter((i) => i.field !== 'deliveryAddress'));
      }
    } else if (
      nextDefaultAddress &&
      (!deliveryAddress.trim() || deliveryAddress.trim() === prevDefaultAddress)
    ) {
      setDeliveryAddress(nextDefaultAddress);
      setBasketIssues((prev) => prev.filter((i) => i.field !== 'deliveryAddress'));
    }
    setShowCustomerSearch(false);
    setAddCustomerOpen(false);
    setExtractedCustomerName(null);
    setNewCustError(null);
    setNewCustExactDuplicate(null);
    setNewCustPotentialDuplicates([]);
    setBasketIssues((prev) => prev.filter((i) => i.field !== 'customer'));
  }

  function openAddCustomerForm(prefillName?: string | null) {
    const initialName = (prefillName ?? extractedCustomerName ?? customerSearchQuery ?? '').trim();
    const isPreviousCustomerDefault =
      Boolean(selectedCustomer?.defaultAddress?.trim()) &&
      deliveryAddress.trim() === selectedCustomer?.defaultAddress?.trim();
    setNewCustName(initialName);
    setNewCustLocality('');
    setNewCustAddress(isPreviousCustomerDefault ? '' : deliveryAddress.trim());
    setNewCustDiscountPct('0');
    setNewCustError(null);
    setNewCustExactDuplicate(null);
    setNewCustPotentialDuplicates([]);
    setAddCustomerOpen(true);
    requestAnimationFrame(() => {
      if (initialName) {
        newCustomerLocalityRef.current?.focus();
      } else {
        newCustomerNameRef.current?.focus();
      }
    });
  }

  async function handleSaveNewCustomer(confirmDuplicate = false) {
    const cleanName = newCustName.trim();
    const cleanLocality = newCustLocality.trim();
    const cleanAddress = newCustAddress.trim();
    const parsedDiscount = newCustDiscountPct.trim() === '' ? 0 : Number(newCustDiscountPct);

    if (!cleanName) {
      setNewCustError('Enter a customer name.');
      newCustomerNameRef.current?.focus();
      return;
    }
    if (!cleanLocality) {
      setNewCustError('Enter a locality or market area.');
      newCustomerLocalityRef.current?.focus();
      return;
    }
    if (!Number.isFinite(parsedDiscount) || parsedDiscount < 0 || parsedDiscount > 100) {
      setNewCustError('Usual discount must be between 0% and 100%.');
      return;
    }

    const discountBps = Math.round(parsedDiscount * 100);
    setNewCustBusy(true);
    setNewCustError(null);

    try {
      if (!confirmDuplicate) {
        const checkParams = new URLSearchParams({
          checkName: cleanName,
          locality: cleanLocality,
        });
        const checkRes = await fetch(`/api/customers?${checkParams.toString()}`, {
          cache: 'no-store',
        });
        if (checkRes.status === 401) {
          router.push(`/signin?next=${encodeURIComponent('/orders/new')}`);
          return;
        }
        if (checkRes.ok) {
          const checkData = (await checkRes.json()) as {
            exactDuplicate: CustomerRecord | null;
            potentialDuplicates: CustomerRecord[];
          };
          if (checkData.exactDuplicate) {
            setNewCustExactDuplicate(checkData.exactDuplicate);
            setNewCustPotentialDuplicates([]);
            setNewCustError(
              `Customer "${checkData.exactDuplicate.name}" in "${checkData.exactDuplicate.locality}" already exists.`,
            );
            return;
          }
          if (checkData.potentialDuplicates.length > 0) {
            setNewCustExactDuplicate(null);
            setNewCustPotentialDuplicates(checkData.potentialDuplicates);
            return;
          }
        }
      }

      const res = await fetch('/api/customers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: cleanName,
          locality: cleanLocality,
          defaultAddress: cleanAddress || null,
          discountBps,
          confirmDuplicate,
        }),
      });

      if (res.status === 401) {
        router.push(`/signin?next=${encodeURIComponent('/orders/new')}`);
        return;
      }

      const data = (await res.json()) as {
        customer?: CustomerRecord;
        existingCustomer?: CustomerRecord;
        potentialDuplicates?: CustomerRecord[];
        error?: { code?: string; message?: string };
      };

      if (res.status === 409 && data.existingCustomer) {
        setNewCustExactDuplicate(data.existingCustomer);
        setNewCustPotentialDuplicates([]);
        setNewCustError(data.error?.message ?? 'Customer already exists in this locality.');
        return;
      }

      if (res.status === 409 && data.potentialDuplicates) {
        setNewCustExactDuplicate(null);
        setNewCustPotentialDuplicates(data.potentialDuplicates);
        return;
      }

      if (!res.ok || !data.customer) {
        setNewCustError(data.error?.message ?? 'Could not save customer.');
        return;
      }

      selectExistingCustomer(data.customer, { forceDefaultAddress: true });
    } catch {
      setNewCustError('Connection error while saving customer.');
    } finally {
      setNewCustBusy(false);
    }
  }

  function handleDiscardDraft() {
    if (
      isDirty &&
      !window.confirm('Discard this unsaved order draft and start fresh?')
    ) {
      return;
    }
    extractRevisionRef.current += 1;
    previewRevisionRef.current += 1;
    setDraftId(crypto.randomUUID());
    setStage('capture');
    setInReview(false);
    setUtterance('');
    setCaptureError(null);
    setSelectedCustomerId(null);
    setLines([]);
    setDeliveryDate('');
    setDeliveryDateText(null);
    setDateNeedsConfirmation(false);
    setDeliveryTimeText('');
    setTimeNeedsAmPm(false);
    setDeliveryAddress('');
    setNotes('');
    setDiscountRequest('none');
    setBasketIssues([]);
    setExtractionMeta(null);
    setCustomerConfidence(null);
    setExtractedCustomerName(null);
    setAddCustomerOpen(false);
    setNewCustError(null);
    setNewCustExactDuplicate(null);
    setNewCustPotentialDuplicates([]);
    setPreview(null);
    setConfirmError(null);
    setLastConfirmToken(null);
    instructionRef.current?.focus();
  }

  // Compute all blocking UI + server issues for the issue summary
  const blockingIssues = useMemo<LocalBlockingIssue[]>(() => {
    const out: LocalBlockingIssue[] = [];

    if (!selectedCustomerId) {
      const custBasketIssue = basketIssues.find(
        (i) =>
          i.code === 'AMBIGUOUS_CUSTOMER' ||
          i.code === 'UNKNOWN_CUSTOMER' ||
          i.code === 'MISSING_CUSTOMER',
      );
      let custMessage = 'Please select a customer for this order.';
      if (custBasketIssue?.code === 'UNKNOWN_CUSTOMER' && extractedCustomerName) {
        custMessage = `Customer “${extractedCustomerName}” isn’t in your list — select a customer or add them.`;
      } else if (custBasketIssue?.code === 'AMBIGUOUS_CUSTOMER') {
        custMessage = `Multiple customers match${extractedCustomerName ? ` “${extractedCustomerName}”` : ''} — please choose the right one.`;
      } else if (custBasketIssue?.message) {
        custMessage = custBasketIssue.message;
      }
      out.push({
        id: 'issue-customer',
        targetId: 'customer-section',
        message: custMessage,
      });
    }

    if (discountRequest === 'other') {
      out.push({
        id: 'issue-discount',
        targetId: 'discount-section',
        message: 'Choose the customer’s usual discount or no discount.',
      });
    }

    if (dateNeedsConfirmation) {
      out.push({
        id: 'issue-date',
        targetId: 'delivery-date-input',
        message:
          basketIssues.find((i) => i.code === 'DELIVERY_DATE_REVIEW')?.message ??
          'Please confirm the delivery date.',
      });
    }

    if (timeNeedsAmPm) {
      out.push({
        id: 'issue-time',
        targetId: 'delivery-time-input',
        message:
          basketIssues.find((i) => i.code === 'DELIVERY_TIME_AMPM')?.message ??
          'Please specify AM or PM for the delivery time.',
      });
    }

    lines.forEach((line, idx) => {
      const serverLine = preview?.lines[idx];
      const itemLabel =
        line.name ??
        (line.productText.trim() ||
          (line.originalMention !== 'Manual entry' ? line.originalMention.trim() : '') ||
          `Item ${idx + 1}`);
      const mergedIssues = mergeDisplayLineIssues(
        line.issues,
        serverLine?.issues,
        line.quantity,
      );
      const combinedMsgs = new Set<string>();
      for (const issue of mergedIssues) {
        if (issue.code === 'AMBIGUOUS_PRODUCT') {
          combinedMsgs.add(`Choose which “${line.originalMention}” item you want.`);
        } else if (issue.code === 'UNKNOWN_PRODUCT') {
          combinedMsgs.add(
            line.originalMention === 'Manual entry'
              ? `Choose a product for ${itemLabel}.`
              : `Select a product for “${line.originalMention}”.`,
          );
        } else if (issue.code === 'MISSING_QUANTITY') {
          combinedMsgs.add(`Enter a quantity for ${itemLabel}.`);
        } else if (issue.code === 'DUPLICATE_SKU') {
          combinedMsgs.add(`${itemLabel} is listed twice — combine quantities or remove one.`);
        } else {
          combinedMsgs.add(`${itemLabel}: ${issue.message}`);
        }
      }
      if (combinedMsgs.size > 0) {
        out.push({
          id: `issue-line-${idx}`,
          targetId: `line-row-${idx}`,
          message: Array.from(combinedMsgs).join(' · '),
        });
      }
    });

    if (preview && !preview.valid) {
      for (const pIssue of preview.issues) {
        if (pIssue.lineIndex === undefined) {
          if (pIssue.field === 'customer' && !selectedCustomerId) continue;
          if (pIssue.field === 'discount' && discountRequest === 'other') continue;
          if (pIssue.field === 'deliveryDate' && dateNeedsConfirmation) continue;
          if (pIssue.field === 'deliveryTime' && timeNeedsAmPm) continue;
          const targetId =
            pIssue.field === 'deliveryAddress'
              ? 'delivery-address-input'
              : pIssue.field === 'deliveryDate'
                ? 'delivery-date-input'
                : pIssue.field === 'deliveryTime'
                  ? 'delivery-time-input'
                  : 'customer-section';
          if (!out.some((x) => x.message === pIssue.message)) {
            out.push({
              id: `issue-server-${pIssue.code}`,
              targetId,
              message: pIssue.message,
            });
          }
        }
      }
    }

    return out;
  }, [
    selectedCustomerId,
    extractedCustomerName,
    basketIssues,
    discountRequest,
    dateNeedsConfirmation,
    timeNeedsAmPm,
    lines,
    preview,
  ]);

  const canConfirm =
    inReview &&
    stage !== 'saving' &&
    !previewLoading &&
    preview?.valid === true &&
    preview.token !== null &&
    blockingIssues.length === 0;

  async function executeConfirm(tokenToSend: string) {
    setStage('saving');
    setConfirmError(null);
    setLastConfirmToken(tokenToSend);

    const priorTotalPaise = preview?.totalPaise ?? null;

    try {
      const res = await fetch('/api/confirm', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: tokenToSend }),
      });

      if (res.status === 401) {
        router.push(`/signin?next=${encodeURIComponent('/orders/new')}`);
        return;
      }

      const data = (await res.json()) as {
        order?: { id: string };
        error?: {
          code?: string;
          message?: string;
          existingOrderId?: string;
          lineIndex?: number;
        };
      };

      if (res.ok && data.order) {
        router.push(`/orders/${data.order.id}?confirmed=1`);
        return;
      }

      setStage('review');
      const err = data.error;

      if (res.status === 409 && err?.code === 'CONFLICT_DRAFT') {
        setConfirmError({
          message: err.message ?? 'This draft was already confirmed with different contents.',
          uncertain: false,
          existingOrderId: err.existingOrderId,
        });
        return;
      }

      if (res.status === 409 && err?.code === 'STALE_REVIEW') {
        const refreshed = await runServerPreview({
          currentDraftId: draftId,
          customerId: selectedCustomerId,
          discountReq: discountRequest,
          delivDate: deliveryDate,
          delivTime: deliveryTimeText,
          delivAddr: deliveryAddress,
          orderNotes: notes,
          draftLines: lines,
        });

        const staleComparison =
          priorTotalPaise &&
          refreshed?.totalPaise &&
          priorTotalPaise !== refreshed.totalPaise
            ? `Previous total ${formatInrPaise(priorTotalPaise)} changed to ${formatInrPaise(refreshed.totalPaise)}.`
            : undefined;

        setConfirmError({
          message:
            err.message ??
            'Price or stock changed since review. Inspect the updated details before confirming.',
          uncertain: false,
          staleComparison,
        });

        if (err.lineIndex !== undefined) {
          document.getElementById(`line-row-${err.lineIndex}`)?.focus();
        }
        return;
      }

      if (res.status === 410) {
        setConfirmError({
          message:
            err?.message ?? 'Preview expired. Refreshing quote for a fresh review.',
          uncertain: false,
        });
        await runServerPreview({
          currentDraftId: draftId,
          customerId: selectedCustomerId,
          discountReq: discountRequest,
          delivDate: deliveryDate,
          delivTime: deliveryTimeText,
          delivAddr: deliveryAddress,
          orderNotes: notes,
          draftLines: lines,
        });
        return;
      }

      setConfirmError({
        message: err?.message ?? 'Order could not be confirmed.',
        uncertain: false,
      });
    } catch {
      // Connection lost after submit: outcome unknown (DESIGN.md + APP_FLOW.md)
      setStage('review');
      setConfirmError({
        message: 'Checking whether this order was saved.',
        uncertain: true,
      });
    }
  }

  return (
    <div className="stack-24">
      <div className="row-wrap" style={{ justifyContent: 'space-between' }}>
        <div>
          <h1 className="page-title">New order</h1>
          <p className="muted-text" style={{ margin: 0 }}>
            {workspaceName} · Speak or type an order, review stock and prices, then confirm.
          </p>
        </div>

        {isDirty && (
          <button type="button" className="btn btn-secondary" onClick={handleDiscardDraft}>
            Discard draft
          </button>
        )}
      </div>

      {/* Capture Section */}
      <section className="card stack-16 reading-width" aria-labelledby="capture-heading">
        <div className="row-wrap" style={{ justifyContent: 'space-between' }}>
          <h2 id="capture-heading" className="section-title" style={{ margin: 0 }}>
            Order instruction
          </h2>
          <button
            type="button"
            className="btn btn-link"
            onClick={() => setHelpOpen(true)}
          >
            Wispr setup help
          </button>
        </div>

        <div>
          <label htmlFor="order-instruction" className="label-text">
            Dictate with Wispr Flow or type the full order (English, Hindi, Hinglish)
          </label>
          <textarea
            ref={instructionRef}
            id="order-instruction"
            className="textarea"
            rows={4}
            maxLength={2000}
            placeholder="Place the cursor here, then use your Wispr Flow shortcut."
            value={utterance}
            onChange={(e) => {
              setUtterance(e.target.value);
              if (captureError) setCaptureError(null);
            }}
          />
          <div className="muted-text" style={{ marginTop: '4px', fontSize: '13px' }}>
            Focus this box, press your Windows Wispr Flow shortcut, speak naturally, then press{' '}
            <strong>Review order</strong>.
          </div>
        </div>

        {/* Status / Errors */}
        <div aria-live="polite" role="status">
          {stage === 'extracting' && (
            <div className="alert alert-info">
              <InfoCircleIcon />
              <span className="alert-body">Finding customer and items…</span>
            </div>
          )}
        </div>

        {captureError && (
          <div className="alert alert-danger" role="alert">
            <ErrorCircleIcon />
            <div className="alert-body stack-16" style={{ gap: '8px' }}>
              <span>{captureError}</span>
              <div className="row-wrap">
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => void handleReviewOrder()}
                >
                  Retry extraction
                </button>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={handleEnterManually}
                >
                  Enter items manually
                </button>
              </div>
            </div>
            <button
              type="button"
              className="alert-close"
              aria-label="Dismiss error"
              onClick={() => setCaptureError(null)}
            >
              <CloseIcon />
            </button>
          </div>
        )}

        <div className="row-wrap">
          <button
            type="button"
            className="btn btn-primary btn-full-mobile"
            aria-label="Review order"
            disabled={stage === 'saving'}
            onClick={() => void handleReviewOrder()}
          >
            {stage === 'extracting' ? 'Reviewing…' : 'Review order'}
          </button>
          <button
            type="button"
            className="btn btn-secondary"
            disabled={stage === 'extracting' || stage === 'saving'}
            onClick={handleEnterManually}
          >
            Enter items manually
          </button>
        </div>

        {/* OF-08 Sample Phrases */}
        <details>
          <summary className="muted-text" style={{ cursor: 'pointer' }}>
            Example phrases (English, Hinglish, Hindi)
          </summary>
          <div className="row-wrap" style={{ marginTop: '8px' }}>
            {SAMPLE_UTTERANCES.map((sample) => (
              <button
                key={sample.label}
                type="button"
                className="btn btn-secondary"
                style={{ fontSize: '13px', minHeight: '36px', padding: '6px 10px' }}
                onClick={() => {
                  setUtterance(sample.text);
                  instructionRef.current?.focus();
                }}
              >
                {sample.label}
              </button>
            ))}
          </div>
        </details>
      </section>

      {/* Review & Clarification Workbench */}
      {inReview && (
        <section aria-labelledby="review-heading" className="stack-24">
          <div className="row-wrap" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
            <h2 id="review-heading" className="section-title" style={{ margin: 0 }}>
              Review order
            </h2>
            {extractionMeta && (
              <span
                className="badge"
                data-testid="extraction-provider-badge"
                title={
                  extractionMeta.fallbackReason
                    ? `Model: ${extractionMeta.model} (${extractionMeta.fallbackReason})`
                    : `Model: ${extractionMeta.model}`
                }
              >
                {extractionMeta.providerUsed === 'gemini'
                  ? `AI · Gemini (${extractionMeta.elapsedMs} ms)`
                  : extractionMeta.fallbackUsed
                    ? `Local fallback engine (${extractionMeta.elapsedMs} ms)`
                    : `Local engine (${extractionMeta.elapsedMs} ms)`}
              </span>
            )}
          </div>

          {/* Issue Summary Banner */}
          {blockingIssues.length > 0 && (
            <div className="alert alert-warning" role="region" aria-label="Items needing review">
              <ErrorCircleIcon />
              <div className="alert-body">
                <strong>Please check before confirming:</strong>
                <ul style={{ margin: '6px 0 0', paddingLeft: '18px' }}>
                  {blockingIssues.map((issue) => (
                    <li key={issue.id}>
                      <a
                        href={`#${issue.targetId}`}
                        onClick={(e) => {
                          e.preventDefault();
                          const el = document.getElementById(issue.targetId);
                          el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                          el?.focus();
                        }}
                      >
                        {issue.message}
                      </a>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          )}

          {confirmError && (
            <div className="alert alert-danger" role="alert">
              <ErrorCircleIcon />
              <div className="alert-body stack-16" style={{ gap: '8px' }}>
                <div>
                  <strong>{confirmError.message}</strong>
                  {confirmError.staleComparison && (
                    <div style={{ marginTop: '4px' }}>{confirmError.staleComparison}</div>
                  )}
                </div>
                <div className="row-wrap">
                  {confirmError.uncertain && lastConfirmToken && (
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={() => void executeConfirm(lastConfirmToken)}
                    >
                      Retry confirm
                    </button>
                  )}
                  {confirmError.uncertain && (
                    <Link href="/orders" className="btn btn-secondary">
                      View history
                    </Link>
                  )}
                  {confirmError.existingOrderId && (
                    <Link
                      href={`/orders/${confirmError.existingOrderId}`}
                      className="btn btn-secondary"
                    >
                      Open existing order
                    </Link>
                  )}
                </div>
              </div>
              <button
                type="button"
                className="alert-close"
                aria-label="Dismiss error"
                onClick={() => setConfirmError(null)}
              >
                <CloseIcon />
              </button>
            </div>
          )}

          <div className="review-grid">
            {/* LEFT COLUMN: Order Lines (>=1024px) */}
            <div className="stack-16">
              <div className="row-wrap" style={{ justifyContent: 'space-between' }}>
                <h3 className="section-title" style={{ margin: 0 }}>
                  Order lines ({lines.length}/{MAX_ORDER_LINES})
                </h3>
                <button
                  type="button"
                  className="btn btn-secondary"
                  disabled={lines.length >= MAX_ORDER_LINES}
                  onClick={addBlankRow}
                >
                  + Add item
                </button>
              </div>

              {lines.length === 0 && (
                <div className="card">
                  <p className="muted-text" style={{ margin: 0 }}>
                    No items in this basket yet. Click <strong>+ Add item</strong> to select a product.
                  </p>
                </div>
              )}

              {lines.map((line, idx) => {
                const serverLine = preview?.lines[idx];
                const mergedIssues = mergeDisplayLineIssues(
                  line.issues,
                  serverLine?.issues,
                  line.quantity,
                );
                const resolvedProd = line.productId
                  ? productById.get(line.productId) ?? null
                  : null;
                const displayName = line.name ?? resolvedProd?.name ?? 'Unresolved item';
                const displaySku = line.sku ?? resolvedProd?.sku ?? null;
                const displaySellUnit = line.sellUnit ?? resolvedProd?.sellUnit ?? 'unit';
                const displayOnHand =
                  serverLine?.onHand ?? line.onHand ?? resolvedProd?.onHand ?? null;
                const displayRate =
                  serverLine?.unitPricePaise ??
                  line.unitPricePaise ??
                  resolvedProd?.unitPricePaise ??
                  null;

                const hasAmbiguousIssue = mergedIssues.some(
                  (i) => i.code === 'AMBIGUOUS_PRODUCT',
                );
                const hasIncompatibleUnit = mergedIssues.some(
                  (i) => i.code === 'INCOMPATIBLE_UNIT',
                );
                const unitSuggestions =
                  line.unitConversion?.suggestedQuantities &&
                  line.unitConversion.suggestedQuantities.length > 0
                    ? line.unitConversion.suggestedQuantities
                    : [{ quantity: 1 }];
                const hasAnyIssue = mergedIssues.length > 0;
                const isSearchOpen = Boolean(rowSearchOpen[line.clientLineId]);
                const searchMatches =
                  rowSearchResults[line.clientLineId] ?? initialProducts;
                const isCorrecting = activeCorrectionIndex === idx;

                return (
                  <div
                    key={line.clientLineId}
                    id={`line-row-${idx}`}
                    tabIndex={-1}
                    className="card stack-16"
                    style={{
                      borderColor: hasAnyIssue ? '#F25454' : 'var(--border-subtle)',
                    }}
                  >
                    <div className="row-wrap" style={{ justifyContent: 'space-between' }}>
                      <div>
                        <div className="muted-text" style={{ fontSize: '13px' }}>
                          {line.originalMention === 'Manual entry'
                            ? 'Manual item'
                            : `Spoken: “${line.originalMention}”`}
                        </div>
                        <div style={{ fontSize: '18px', fontWeight: 700, marginTop: '2px' }}>
                          {displayName}
                        </div>
                        <div className="row-wrap" style={{ gap: '8px', marginTop: '4px' }}>
                          {displaySku && <span className="badge">{displaySku}</span>}
                          {line.confidenceScore !== undefined && line.productId && (
                            <span className="badge" style={{ fontSize: '12px' }}>
                              Match {line.confidenceScore}%
                            </span>
                          )}
                          {line.unitConversion?.convertedFromLabel && (
                            <span className="badge" style={{ fontSize: '12px' }}>
                              From {line.unitConversion.convertedFromLabel}
                            </span>
                          )}
                          {line.variantLabel && (
                            <span className="muted-text" style={{ fontSize: '13px' }}>
                              {line.variantLabel}
                            </span>
                          )}
                          {displayRate && (
                            <span className="muted-text tabular" style={{ fontSize: '13px' }}>
                              {formatInrPaise(displayRate)} / {displaySellUnit}
                            </span>
                          )}
                          {displayOnHand !== null && (
                            <span className="muted-text tabular" style={{ fontSize: '13px' }}>
                              · Stock: {displayOnHand} {displaySellUnit}s
                            </span>
                          )}
                        </div>
                      </div>

                      <div style={{ textAlign: 'right' }}>
                        <div className="muted-text" style={{ fontSize: '12px' }}>
                          Line net
                        </div>
                        <div className="tabular" style={{ fontWeight: 700, fontSize: '18px' }}>
                          {serverLine?.netPaise ? formatInrPaise(serverLine.netPaise) : '—'}
                        </div>
                      </div>
                    </div>

                    {/* Line Issues */}
                    {mergedIssues.length > 0 && (
                      <div className="alert alert-warning" role="status">
                        <ErrorCircleIcon />
                        <div className="alert-body stack-16" style={{ gap: '8px' }}>
                          {hasAmbiguousIssue && <strong>Choose a variant</strong>}
                          {mergedIssues.map((issue) => (
                            <div key={issue.code}>{issue.message}</div>
                          ))}
                          {hasIncompatibleUnit && (
                            <div className="row-wrap" style={{ gap: '8px' }}>
                              {unitSuggestions.map((sug) => (
                                <button
                                  key={`sug-${sug.quantity}`}
                                  type="button"
                                  className="btn btn-secondary"
                                  style={{ minHeight: '36px', padding: '6px 12px' }}
                                  onClick={() => applySellingUnitQuantity(idx, sug.quantity)}
                                >
                                  Use {sug.quantity}{' '}
                                  {displaySellUnit}
                                  {sug.quantity === 1 ? '' : 's'}
                                  {sug.measureLabel ? ` (${sug.measureLabel})` : ''}
                                </button>
                              ))}
                              <button
                                type="button"
                                className="btn btn-secondary"
                                style={{ minHeight: '36px', padding: '6px 12px' }}
                                onClick={() =>
                                  setRowSearchOpen((prev) => ({
                                    ...prev,
                                    [line.clientLineId]: true,
                                  }))
                                }
                              >
                                Switch item
                              </button>
                            </div>
                          )}
                        </div>
                      </div>
                    )}

                    {/* Candidate Radio Choices */}
                    {!line.productId && line.candidates.length > 0 && (
                      <fieldset style={{ border: 'none', padding: 0, margin: 0 }}>
                        <legend className="label-text">
                          Candidates for “{line.originalMention}”
                        </legend>
                        <div className="stack-16" style={{ gap: '8px' }}>
                          {line.candidates.map((cand) => (
                            <label key={cand.product.id} className="radio-option">
                              <input
                                type="radio"
                                name={`cand-${line.clientLineId}`}
                                checked={line.productId === cand.product.id}
                                onChange={() => selectProductForRow(idx, cand.product)}
                              />
                              <div>
                                <div style={{ fontWeight: 600 }}>{cand.product.name}</div>
                                <div className="muted-text tabular" style={{ fontSize: '13px' }}>
                                  {cand.product.sku} · {cand.product.sellUnit} ·{' '}
                                  {formatInrPaise(cand.product.unitPricePaise)} · Stock:{' '}
                                  {cand.product.onHand ?? 0}
                                </div>
                              </div>
                            </label>
                          ))}
                        </div>
                      </fieldset>
                    )}

                    {/* Quantity + Unit + Actions */}
                    <div className="row-wrap" style={{ alignItems: 'flex-end' }}>
                      <div style={{ width: '140px' }}>
                        <label htmlFor={`qty-${line.clientLineId}`} className="label-text">
                          Quantity for {displayName}
                          <span className="required-star" aria-hidden="true">*</span>
                        </label>
                        <input
                          id={`qty-${line.clientLineId}`}
                          type="number"
                          min={1}
                          max={MAX_LINE_QUANTITY}
                          step={1}
                          required
                          aria-required="true"
                          className="input tabular"
                          value={line.quantity ?? ''}
                          onChange={(e) => updateRowQuantity(idx, e.target.value)}
                        />
                      </div>
                      <div style={{ paddingBottom: '10px', fontWeight: 600 }}>
                        {displaySellUnit}
                      </div>

                      <div className="row-wrap" style={{ marginLeft: 'auto' }}>
                        <button
                          type="button"
                          className="btn btn-secondary"
                          onClick={() =>
                            setRowSearchOpen((prev) => ({
                              ...prev,
                              [line.clientLineId]: !isSearchOpen,
                            }))
                          }
                        >
                          {isSearchOpen ? 'Hide search' : 'Search catalogue'}
                        </button>
                        <button
                          type="button"
                          className="btn btn-secondary"
                          onClick={() => {
                            setActiveCorrectionIndex(isCorrecting ? null : idx);
                            setCorrectionError(null);
                            if (!isCorrecting) {
                              requestAnimationFrame(() => correctionInputRef.current?.focus());
                            }
                          }}
                        >
                          {isCorrecting ? 'Cancel correction' : 'Voice correction'}
                        </button>
                        <button
                          type="button"
                          className="btn btn-danger"
                          aria-label={`Remove ${displayName}`}
                          onClick={() => removeRow(idx)}
                        >
                          Remove
                        </button>
                      </div>
                    </div>

                    {/* Inline Catalogue Search */}
                    {isSearchOpen && (
                      <div
                        className="stack-16"
                        style={{
                          paddingTop: '12px',
                          borderTop: '1px solid var(--border-subtle)',
                        }}
                      >
                        <div>
                          <label
                            htmlFor={`row-search-${line.clientLineId}`}
                            className="label-text"
                          >
                            Search catalogue for {displayName}
                          </label>
                          <input
                            id={`row-search-${line.clientLineId}`}
                            type="search"
                            className="input"
                            placeholder="Type SKU, product name, or alias"
                            value={rowSearchQueries[line.clientLineId] ?? ''}
                            onChange={(e) =>
                              void searchProductsForRow(line.clientLineId, e.target.value)
                            }
                          />
                        </div>
                        <div className="stack-16" style={{ gap: '8px' }}>
                          {searchMatches.map((prod) => (
                            <button
                              key={prod.id}
                              type="button"
                              className="radio-option"
                              style={{ width: '100%', textAlign: 'left' }}
                              onClick={() => selectProductForRow(idx, prod)}
                            >
                              <div>
                                <div style={{ fontWeight: 600 }}>
                                  {prod.name}{' '}
                                  <span className="badge" style={{ marginLeft: '6px' }}>
                                    {prod.sku}
                                  </span>
                                </div>
                                <div className="muted-text tabular" style={{ fontSize: '13px' }}>
                                  {prod.sellUnit} · {formatInrPaise(prod.unitPricePaise)} · Stock:{' '}
                                  {prod.onHand ?? 0}
                                </div>
                              </div>
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Inline Row Voice / Text Correction */}
                    {isCorrecting && (
                      <div
                        className="stack-16"
                        style={{
                          paddingTop: '12px',
                          borderTop: '1px solid var(--border-subtle)',
                        }}
                      >
                        <div>
                          <label htmlFor={`corr-${line.clientLineId}`} className="label-text">
                            Correction for {displayName}
                          </label>
                          <input
                            ref={correctionInputRef}
                            id={`corr-${line.clientLineId}`}
                            type="text"
                            className="input"
                            placeholder='Focus here and dictate via Flow (e.g., "classic 750" or "15 packs")'
                            value={correctionText}
                            onChange={(e) => setCorrectionText(e.target.value)}
                          />
                        </div>
                        {correctionError && (
                          <div className="alert alert-danger" role="alert">
                            <ErrorCircleIcon />
                            <span className="alert-body">{correctionError}</span>
                            <button
                              type="button"
                              className="alert-close"
                              aria-label="Dismiss error"
                              onClick={() => setCorrectionError(null)}
                            >
                              <CloseIcon />
                            </button>
                          </div>
                        )}
                        <div className="row-wrap">
                          <button
                            type="button"
                            className="btn btn-primary"
                            disabled={correctionBusy}
                            onClick={() => void handleApplyRowCorrection(idx)}
                          >
                            {correctionBusy ? 'Applying…' : 'Apply correction'}
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {/* RIGHT COLUMN: Customer, Delivery, Discount, Totals (>=1024px) */}
            <div className="stack-16">
              {/* Customer Picker */}
              <div id="customer-section" tabIndex={-1} className="card stack-16">
                <div className="row-wrap" style={{ justifyContent: 'space-between' }}>
                  <h3 className="section-title" style={{ margin: 0 }}>
                    Customer
                    <span className="required-star" aria-hidden="true">*</span>
                  </h3>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={() => setShowCustomerSearch((v) => !v)}
                  >
                    {showCustomerSearch ? 'Hide picker' : 'Change customer'}
                  </button>
                </div>

                {selectedCustomer ? (
                  <div>
                    <div className="row-wrap" style={{ justifyContent: 'space-between' }}>
                      <div style={{ fontWeight: 700, fontSize: '18px' }}>
                        {selectedCustomer.name}
                      </div>
                      {customerConfidence !== null && (
                        <span className="badge" style={{ fontSize: '12px' }}>
                          Match {customerConfidence}%
                        </span>
                      )}
                    </div>
                    <div className="muted-text">
                      {selectedCustomer.locality}
                      {selectedCustomer.defaultAddress
                        ? ` · ${selectedCustomer.defaultAddress}`
                        : ''}
                    </div>
                    <div className="muted-text" style={{ fontSize: '13px', marginTop: '4px' }}>
                      Usual discount: {(selectedCustomer.discountBps / 100).toFixed(2)}%
                    </div>
                  </div>
                ) : !extractedCustomerName ? (
                  <div className="alert alert-warning" role="status">
                    <ErrorCircleIcon />
                    <span className="alert-body">
                      {basketIssues.find((i) => i.field === 'customer')?.message ??
                        'Please choose a customer below or add a new customer.'}
                    </span>
                  </div>
                ) : null}

                {(!selectedCustomer || showCustomerSearch) && (
                  <div className="stack-16" style={{ gap: '12px' }}>
                    {!selectedCustomer && extractedCustomerName && !addCustomerOpen && (
                      <div
                        className="alert alert-info"
                        style={{ justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap' }}
                      >
                        <InfoCircleIcon />
                        <div className="alert-body">
                          New customer <strong>“{extractedCustomerName}”</strong> — select from the list below or add them.
                        </div>
                        <button
                          type="button"
                          className="btn btn-primary"
                          onClick={() => openAddCustomerForm(extractedCustomerName)}
                        >
                          Add New Customer
                        </button>
                      </div>
                    )}

                    {!addCustomerOpen && (
                      <div className="stack-16" style={{ gap: '8px' }}>
                        <div className="row-wrap" style={{ justifyContent: 'space-between', alignItems: 'flex-end' }}>
                          <div style={{ flex: '1 1 200px' }}>
                            <label htmlFor="inline-customer-search" className="label-text">
                              Search customers
                            </label>
                            <input
                              id="inline-customer-search"
                              type="search"
                              className="input"
                              placeholder="Filter by shop name or locality"
                              value={customerSearchQuery}
                              onChange={(e) => void searchCustomersInline(e.target.value)}
                            />
                          </div>
                          {(!extractedCustomerName || selectedCustomer) && (
                            <button
                              type="button"
                              className="btn btn-secondary"
                              onClick={() => openAddCustomerForm(extractedCustomerName ?? customerSearchQuery)}
                            >
                              Add New Customer
                            </button>
                          )}
                        </div>
                        {customerCandidates.map((c) => (
                          <label key={c.id} className="radio-option">
                            <input
                              type="radio"
                              name="selected-customer"
                              checked={selectedCustomerId === c.id}
                              onChange={() => selectExistingCustomer(c)}
                            />
                            <div>
                              <div style={{ fontWeight: 600 }}>
                                {c.name} — {c.locality}
                              </div>
                              <div className="muted-text" style={{ fontSize: '13px' }}>
                                {c.defaultAddress ?? 'No default address'} · Usual discount:{' '}
                                {(c.discountBps / 100).toFixed(2)}%
                              </div>
                            </div>
                          </label>
                        ))}
                      </div>
                    )}

                    {addCustomerOpen && (
                      <div
                        className="stack-16"
                        style={{
                          paddingTop: '12px',
                          borderTop: '1px solid var(--border-subtle)',
                        }}
                      >
                        <div className="row-wrap" style={{ justifyContent: 'space-between' }}>
                          <h4 style={{ margin: 0, fontSize: '16px', fontWeight: 700 }}>
                            Add new customer
                          </h4>
                          <button
                            type="button"
                            className="btn btn-secondary"
                            style={{ minHeight: '36px', padding: '6px 12px' }}
                            disabled={newCustBusy}
                            onClick={() => {
                              setAddCustomerOpen(false);
                              setNewCustError(null);
                              setNewCustExactDuplicate(null);
                              setNewCustPotentialDuplicates([]);
                            }}
                          >
                            Cancel
                          </button>
                        </div>

                        <p className="muted-text" style={{ margin: 0, fontSize: '13px' }}>
                          Dictate with Wispr Flow or type details below. Your current order items stay preserved.
                        </p>

                        <div>
                          <label htmlFor="new-customer-name" className="label-text">
                            Customer name
                            <span className="required-star" aria-hidden="true">*</span>
                          </label>
                          <input
                            ref={newCustomerNameRef}
                            id="new-customer-name"
                            type="text"
                            required
                            aria-required="true"
                            className="input"
                            maxLength={160}
                            placeholder="e.g. Anand Kirana"
                            value={newCustName}
                            onChange={(e) => {
                              setNewCustName(e.target.value);
                              setNewCustExactDuplicate(null);
                              setNewCustPotentialDuplicates([]);
                              if (newCustError) setNewCustError(null);
                            }}
                          />
                        </div>

                        <div>
                          <label htmlFor="new-customer-locality" className="label-text">
                            Locality / market
                            <span className="required-star" aria-hidden="true">*</span>
                          </label>
                          <input
                            ref={newCustomerLocalityRef}
                            id="new-customer-locality"
                            type="text"
                            required
                            aria-required="true"
                            className="input"
                            maxLength={160}
                            placeholder="Dictate or type locality (e.g. Station Road)"
                            value={newCustLocality}
                            onChange={(e) => {
                              setNewCustLocality(e.target.value);
                              setNewCustExactDuplicate(null);
                              setNewCustPotentialDuplicates([]);
                              if (newCustError) setNewCustError(null);
                            }}
                          />
                        </div>

                        <div>
                          <label htmlFor="new-customer-address" className="label-text">
                            Default delivery address (optional)
                          </label>
                          <input
                            id="new-customer-address"
                            type="text"
                            className="input"
                            maxLength={240}
                            placeholder="Dictate or type shop address"
                            value={newCustAddress}
                            onChange={(e) => setNewCustAddress(e.target.value)}
                          />
                        </div>

                        <div>
                          <label htmlFor="new-customer-discount" className="label-text">
                            Usual discount % (optional)
                          </label>
                          <input
                            id="new-customer-discount"
                            type="number"
                            min={0}
                            max={100}
                            step={0.25}
                            className="input tabular"
                            value={newCustDiscountPct}
                            onChange={(e) => setNewCustDiscountPct(e.target.value)}
                          />
                        </div>

                        {newCustError && (
                          <div className="alert alert-danger" role="alert">
                            <ErrorCircleIcon />
                            <div className="alert-body stack-16" style={{ gap: '8px' }}>
                              <span>{newCustError}</span>
                              {newCustExactDuplicate && (
                                <div>
                                  <button
                                    type="button"
                                    className="btn btn-secondary"
                                    onClick={() => selectExistingCustomer(newCustExactDuplicate)}
                                  >
                                    Use {newCustExactDuplicate.name} ({newCustExactDuplicate.locality})
                                  </button>
                                </div>
                              )}
                            </div>
                            <button
                              type="button"
                              className="alert-close"
                              aria-label="Dismiss error"
                              onClick={() => {
                                setNewCustError(null);
                                setNewCustExactDuplicate(null);
                              }}
                            >
                              <CloseIcon />
                            </button>
                          </div>
                        )}

                        {newCustPotentialDuplicates.length > 0 && (
                          <div className="alert alert-warning" role="region" aria-label="Potential duplicate customers">
                            <ErrorCircleIcon />
                            <div className="alert-body stack-16" style={{ gap: '8px', width: '100%' }}>
                              <strong>Similar customer already exists</strong>
                              <span>
                                Pick an existing customer below or confirm adding a new one:
                              </span>
                              <div className="stack-16" style={{ gap: '6px' }}>
                                {newCustPotentialDuplicates.map((dup) => (
                                  <div
                                    key={dup.id}
                                    className="row-wrap"
                                    style={{ justifyContent: 'space-between', alignItems: 'center' }}
                                  >
                                    <div>
                                      <strong>{dup.name}</strong> — {dup.locality}
                                      {dup.defaultAddress ? ` (${dup.defaultAddress})` : ''}
                                    </div>
                                    <button
                                      type="button"
                                      className="btn btn-secondary"
                                      style={{ minHeight: '36px', padding: '6px 10px' }}
                                      onClick={() => selectExistingCustomer(dup)}
                                    >
                                      Select existing
                                    </button>
                                  </div>
                                ))}
                              </div>
                              <div className="row-wrap">
                                <button
                                  type="button"
                                  className="btn btn-primary"
                                  disabled={newCustBusy}
                                  onClick={() => void handleSaveNewCustomer(true)}
                                >
                                  {newCustBusy ? 'Saving…' : 'Confirm & create new customer'}
                                </button>
                              </div>
                            </div>
                          </div>
                        )}

                        {!newCustExactDuplicate && newCustPotentialDuplicates.length === 0 && (
                          <div className="row-wrap">
                            <button
                              type="button"
                              className="btn btn-primary"
                              disabled={newCustBusy}
                              onClick={() => void handleSaveNewCustomer(false)}
                            >
                              {newCustBusy ? 'Checking & saving…' : 'Save customer'}
                            </button>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Delivery & Discount */}
              <div id="delivery-section" className="card stack-16">
                <div className="row-wrap" style={{ justifyContent: 'space-between' }}>
                  <h3 className="section-title" style={{ margin: 0 }}>
                    Delivery & terms
                  </h3>
                  <span className="badge">Timezone: Asia/Kolkata</span>
                </div>

                <div>
                  <label htmlFor="delivery-date-input" className="label-text">
                    Delivery date
                    {deliveryDate && (
                      <span className="muted-text" style={{ fontWeight: 400, marginLeft: '8px' }}>
                        ({formatDeliveryDateDisplay(deliveryDate)})
                      </span>
                    )}
                  </label>
                  <input
                    id="delivery-date-input"
                    type="date"
                    className="input"
                    value={deliveryDate}
                    onChange={(e) => {
                      setDeliveryDate(e.target.value);
                      setDateNeedsConfirmation(false);
                    }}
                  />
                  {deliveryDateText && (
                    <div className="muted-text" style={{ fontSize: '13px', marginTop: '4px' }}>
                      Spoken phrase: “{deliveryDateText}”
                    </div>
                  )}
                  {dateNeedsConfirmation && (
                    <div className="alert alert-warning" style={{ marginTop: '8px' }}>
                      <ErrorCircleIcon />
                      <div className="alert-body stack-16" style={{ gap: '6px' }}>
                        <span>Please confirm the delivery date before placing the order.</span>
                        {deliveryDate && (
                          <button
                            type="button"
                            className="btn btn-secondary"
                            onClick={() => setDateNeedsConfirmation(false)}
                          >
                            Confirm {formatDeliveryDateDisplay(deliveryDate)}
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                </div>

                <div>
                  <label htmlFor="delivery-time-input" className="label-text">
                    Delivery time instruction
                  </label>
                  <input
                    id="delivery-time-input"
                    type="text"
                    className="input"
                    placeholder="e.g. before 10 AM"
                    value={deliveryTimeText}
                    onChange={(e) => {
                      setDeliveryTimeText(e.target.value);
                      setTimeNeedsAmPm(false);
                    }}
                  />
                  {timeNeedsAmPm && (
                    <div className="row-wrap" style={{ marginTop: '8px' }}>
                      <button
                        type="button"
                        className="btn btn-secondary"
                        onClick={() => {
                          setDeliveryTimeText((prev) => `${prev.trim()} AM`);
                          setTimeNeedsAmPm(false);
                        }}
                      >
                        Use AM
                      </button>
                      <button
                        type="button"
                        className="btn btn-secondary"
                        onClick={() => {
                          setDeliveryTimeText((prev) => `${prev.trim()} PM`);
                          setTimeNeedsAmPm(false);
                        }}
                      >
                        Use PM
                      </button>
                    </div>
                  )}
                </div>

                <div>
                  <label htmlFor="delivery-address-input" className="label-text">
                    Delivery address
                    {(Boolean(deliveryDate) || Boolean(deliveryTimeText.trim())) && (
                      <span className="required-star" aria-hidden="true">*</span>
                    )}
                  </label>
                  <input
                    id="delivery-address-input"
                    type="text"
                    required={Boolean(deliveryDate) || Boolean(deliveryTimeText.trim())}
                    aria-required={Boolean(deliveryDate) || Boolean(deliveryTimeText.trim())}
                    className="input"
                    placeholder="Enter delivery destination"
                    value={deliveryAddress}
                    onChange={(e) => setDeliveryAddress(e.target.value)}
                  />
                </div>

                <fieldset
                  id="discount-section"
                  tabIndex={-1}
                  style={{ border: 'none', padding: 0, margin: 0 }}
                >
                  <legend className="label-text">Discount</legend>
                  <div className="stack-16" style={{ gap: '8px' }}>
                    <label className="radio-option">
                      <input
                        type="radio"
                        name="discount-choice"
                        checked={discountRequest === 'none'}
                        onChange={() => setDiscountRequest('none')}
                      />
                      <span>No discount (₹0.00)</span>
                    </label>
                    <label className="radio-option">
                      <input
                        type="radio"
                        name="discount-choice"
                        checked={discountRequest === 'usual'}
                        onChange={() => setDiscountRequest('usual')}
                      />
                      <span>
                        Usual customer discount
                        {selectedCustomer
                          ? ` (${(selectedCustomer.discountBps / 100).toFixed(2)}%)`
                          : ''}
                      </span>
                    </label>
                  </div>
                </fieldset>

                <div>
                  <label htmlFor="order-notes-input" className="label-text">
                    Notes
                  </label>
                  <input
                    id="order-notes-input"
                    type="text"
                    className="input"
                    placeholder="Optional delivery or packing notes"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                  />
                </div>
              </div>

              {/* Summary & Confirm */}
              <div className="card stack-16 mobile-sticky-bar">
                <h3 className="section-title" style={{ margin: 0 }}>
                  Order summary
                </h3>

                <div className="sr-only" aria-live="polite">
                  {liveTotalAnnouncement}
                </div>

                {previewError && (
                  <div className="alert alert-danger" role="alert">
                    <ErrorCircleIcon />
                    <span className="alert-body">{previewError}</span>
                    <button
                      type="button"
                      className="alert-close"
                      aria-label="Dismiss error"
                      onClick={() => setPreviewError(null)}
                    >
                      <CloseIcon />
                    </button>
                  </div>
                )}

                <dl
                  style={{
                    margin: 0,
                    display: 'grid',
                    gridTemplateColumns: '1fr auto',
                    gap: '8px 16px',
                  }}
                >
                  <dt className="muted-text">Subtotal</dt>
                  <dd className="tabular" style={{ margin: 0, textAlign: 'right' }}>
                    {preview ? formatInrPaise(preview.grossPaise) : '—'}
                  </dd>

                  <dt className="muted-text">Discount</dt>
                  <dd className="tabular" style={{ margin: 0, textAlign: 'right' }}>
                    {preview ? formatInrPaise(preview.discountPaise) : '—'}
                  </dd>

                  <dt style={{ fontWeight: 800, fontSize: '18px' }}>Order total</dt>
                  <dd
                    className="tabular"
                    style={{ margin: 0, textAlign: 'right', fontWeight: 800, fontSize: '18px' }}
                  >
                    {preview ? formatInrPaise(preview.totalPaise) : '—'}
                  </dd>
                </dl>

                <button
                  type="button"
                  className="btn btn-primary"
                  aria-label="Confirm order"
                  style={{ width: '100%' }}
                  disabled={!canConfirm}
                  onClick={() => {
                    if (preview?.token) void executeConfirm(preview.token);
                  }}
                >
                  {stage === 'saving'
                    ? 'Confirming order…'
                    : previewLoading
                      ? 'Checking stock & prices…'
                      : 'Confirm order'}
                </button>

                {!canConfirm && (
                  <div className="muted-text" style={{ fontSize: '13px' }}>
                    {blockingIssues.length > 0
                      ? 'Confirm activates once all highlighted issues are resolved.'
                      : previewLoading
                        ? 'Updating verified prices and stock…'
                        : 'Verify order details to confirm.'}
                  </div>
                )}
              </div>
            </div>
          </div>
        </section>
      )}

      <WisprHelpModal
        open={helpOpen}
        onClose={() => {
          setHelpOpen(false);
          requestAnimationFrame(() => instructionRef.current?.focus());
        }}
      />
    </div>
  );
}
