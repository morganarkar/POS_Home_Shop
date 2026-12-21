import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
  User,
} from 'firebase/auth';
import {
  Menu,
  Printer,
  WifiOff,
  CheckCircle2,
  RotateCcw,
  Copy,
  Check,
  Eye,
  EyeOff,
  MailCheck,
  FileDown,
} from 'lucide-react';
import { ErrorBoundary } from './components/ErrorBoundary';
import {
  CustomerFormModal,
  Modal,
  OpeningBalanceModal,
  RepaymentModal,
  ReversalModal,
} from './components/Modals';
import { PosView } from './components/PosView';
import { CustomersView } from './components/CustomersView';
import { ProductsView } from './components/ProductsView';
import { StatementsView } from './components/StatementsView';
import {
  OwnerGuideModal,
  ShopSettingsModal,
  StaffModal,
} from './components/SettingsModal';
import {
  PrintableReceipt,
  ReceiptContent,
  triggerBrowserPrint,
} from './components/ReceiptPrintView';
import { StatementPrintContent } from './components/StatementPrintView';
import { CustomerCreditPdfContent } from './components/CustomerCreditPdfView';
import { computeCustomerTotalCreditStatement } from './domain/ledger';
import { StoreSnapshot } from './domain/storeEngine';
import {
  AuthSession,
  CartItem,
  Customer,
  Invoice,
  MonthlyCustomerStatement,
  Payment,
  PaymentMethod,
  PaymentMode,
} from './domain/types';
import { demoRepository, resetDemoStore } from './services/demoStore';
import {
  auth,
  BOOTSTRAPPED_OWNER_EMAIL,
  firebaseProjectId,
  googleProvider,
  hasValidFirebaseConfig,
  testConnection,
} from './services/firebase';
import {
  createFirestoreRepository,
  ensureLiveStoreInitialized,
  lookupStaffRole,
} from './services/firestoreRepo';
import { StoreRepository } from './services/repository';

type NavTab = 'pos' | 'customers' | 'products' | 'statements';

function getAuthErrorInfo(err: unknown): { message: string; unauthorizedDomain?: string } {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code ?? '')
      : '';
  const rawMessage = err instanceof Error ? err.message : String(err ?? '');

  if (code === 'auth/unauthorized-domain' || rawMessage.includes('auth/unauthorized-domain')) {
    const hostname = typeof window !== 'undefined' ? window.location.hostname : '';
    return {
      unauthorizedDomain: hostname,
      message: 'ဤဝဘ်လိပ်စာ (Domain) ကို Firebase Authentication တွင် ခွင့်ပြုမထားသေးပါ။',
    };
  }
  if (code === 'auth/popup-blocked') {
    return {
      message:
        'ဘရောက်ဇာက Google ဝင်ရောက်သည့် ဝင်းဒိုး (Popup) ကို ပိတ်ထားပါသည်။ Popup ခွင့်ပြုပြီး ပြန်စမ်းပါ။',
    };
  }
  if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
    return {
      message: 'Google အကောင့် ရွေးချယ်မှုကို ပိတ်လိုက်ပါသည်။ လိုအပ်ပါက ပြန်လည်ဝင်ရောက်ပါ။',
    };
  }
  if (code === 'auth/network-request-failed') {
    return {
      message: 'အင်တာနက်ချိတ်ဆက်မှု မအောင်မြင်ပါ။ လိုင်းစစ်ဆေးပြီး ပြန်စမ်းပါ။',
    };
  }
  if (code === 'auth/email-already-in-use') {
    return {
      message: 'ဤအီးမေးလ်ဖြင့် အကောင့်ဖွင့်ပြီးသား ဖြစ်ပါသည်။ ဝင်ရောက်မည် (Sign In) ကို ရွေးပါ။',
    };
  }
  if (code === 'auth/invalid-email') {
    return {
      message: 'အီးမေးလ် ပုံစံ မမှန်ကန်ပါ။ မှန်ကန်သော အီးမေးလ် ရိုက်ထည့်ပါ။',
    };
  }
  if (code === 'auth/weak-password') {
    return {
      message: 'စကားဝှက်သည် အနည်းဆုံး ၆ လုံး ရှိရပါမည်။',
    };
  }
  if (
    code === 'auth/invalid-credential' ||
    code === 'auth/wrong-password' ||
    code === 'auth/user-not-found'
  ) {
    return {
      message: 'အီးမေးလ် သို့မဟုတ် စကားဝှက် မမှန်ကန်ပါ။ ပြန်လည်စစ်ဆေးပါ။',
    };
  }
  if (code === 'auth/user-disabled') {
    return {
      message: 'ဤအကောင့်ကို ပိတ်ထားပါသည်။ ဆိုင်ပိုင်ရှင်ထံ ဆက်သွယ်ပါ။',
    };
  }
  if (code === 'auth/operation-not-allowed') {
    return {
      message:
        'Firebase Console တွင် ဤဝင်ရောက်နည်း (Email/Password သို့မဟုတ် Google) ကို ဖွင့်မထားသေးပါ။ ဆိုင်ပိုင်ရှင်မှ Authentication → Sign-in method တွင် ဖွင့်ပေးပါ။',
    };
  }
  if (code === 'auth/too-many-requests') {
    return {
      message: 'အကြိမ်ရေ များစွာ ကြိုးစားထားပါသည်။ ခေတ္တစောင့်ပြီးမှ ပြန်စမ်းပါ။',
    };
  }
  if (code === 'auth/invalid-api-key' || code === 'auth/app-not-authorized') {
    return {
      message: 'Firebase ချိတ်ဆက်မှု အချက်အလက် မမှန်ကန်ပါ။ firebase-applet-config.json ကို စစ်ဆေးပါ။',
    };
  }
  return {
    message: rawMessage || 'အကောင့်ဖြင့် ဝင်ရောက်၍ မရပါ။',
  };
}

function MainApp() {
  const [authReady, setAuthReady] = useState(!hasValidFirebaseConfig);
  const [session, setSession] = useState<AuthSession | null>(null);
  const [unverifiedUser, setUnverifiedUser] = useState<User | null>(null);
  const [authMode, setAuthMode] = useState<'signin' | 'signup'>('signin');
  const [emailInput, setEmailInput] = useState('');
  const [passwordInput, setPasswordInput] = useState('');
  const [confirmPasswordInput, setConfirmPasswordInput] = useState('');
  const [displayNameInput, setDisplayNameInput] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [authError, setAuthError] = useState('');
  const [authInfo, setAuthInfo] = useState('');
  const [unauthorizedDomain, setUnauthorizedDomain] = useState('');
  const [domainCopied, setDomainCopied] = useState(false);
  const [authBusy, setAuthBusy] = useState(false);

  const [snapshot, setSnapshot] = useState<StoreSnapshot | null>(null);
  const [loadingData, setLoadingData] = useState(false);
  const [dataError, setDataError] = useState('');
  const [toast, setToast] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<NavTab>('pos');
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);

  // Preserved POS state across tab switches & offline blips
  const [cart, setCart] = useState<CartItem[]>([]);
  const [posCustomerId, setPosCustomerId] = useState<string | null>(null);
  const [statementCustomerId, setStatementCustomerId] = useState<string | null>(null);

  // Modals
  const [customerModal, setCustomerModal] = useState<{ open: boolean; editing: Customer | null; selectInPos?: boolean }>({
    open: false,
    editing: null,
  });
  const [repaymentCustomer, setRepaymentCustomer] = useState<Customer | null>(null);
  const [openingCustomer, setOpeningCustomer] = useState<Customer | null>(null);
  const [reversalTarget, setReversalTarget] = useState<{
    targetType: 'invoice' | 'payment' | 'opening_balance';
    targetId: string;
    label: string;
  } | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [staffOpen, setStaffOpen] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);

  // Printable state
  const [receiptPreview, setReceiptPreview] = useState<PrintableReceipt | null>(null);
  const [printStatement, setPrintStatement] = useState<MonthlyCustomerStatement | null>(null);
  const [creditPdfCustomerId, setCreditPdfCustomerId] = useState<string | null>(null);

  // Network offline detection
  const [offline, setOffline] = useState(() => !navigator.onLine);
  useEffect(() => {
    const onOnline = () => setOffline(false);
    const onOffline = () => setOffline(true);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  // Close settings dropdown on outside click
  useEffect(() => {
    if (!menuOpen) return;
    const handleClick = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClick);
    return () => document.removeEventListener('mousedown', handleClick);
  }, [menuOpen]);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast((curr) => (curr === msg ? null : curr)), 3200);
  }, []);

  const repository: StoreRepository | null = useMemo(() => {
    if (!session) return null;
    if (session.mode === 'demo') return demoRepository;
    return createFirestoreRepository(session.role);
  }, [session]);

  const refreshData = useCallback(async (repo: StoreRepository) => {
    setLoadingData(true);
    setDataError('');
    try {
      const next = await repo.loadSnapshot();
      setSnapshot(next);
    } catch (err) {
      let msg = err instanceof Error ? err.message : 'ဒေတာ ရယူမရပါ။';
      try {
        const parsed = JSON.parse(msg);
        if (parsed?.error) msg = parsed.error;
      } catch {
        // leave plain message
      }
      setDataError(msg);
    } finally {
      setLoadingData(false);
    }
  }, []);

  useEffect(() => {
    if (repository) {
      void refreshData(repository);
    }
  }, [repository, refreshData]);

  const activeCreditPdfStatement = useMemo(() => {
    if (!creditPdfCustomerId || !snapshot) return null;
    const customer = snapshot.customers.find((c) => c.id === creditPdfCustomerId);
    if (!customer) return null;
    const invMap = new Map<string, Invoice>();
    for (const inv of snapshot.invoices) invMap.set(inv.id, inv);
    return computeCustomerTotalCreditStatement(customer, snapshot.ledgerEvents, invMap, Date.now());
  }, [creditPdfCustomerId, snapshot]);

  const verifyAndEnterSession = useCallback(async (user: User, forceRefreshToken = false) => {
    if (!auth) return;
    setAuthError('');
    try {
      if (!user.email || !user.emailVerified) {
        setUnverifiedUser(user);
        setSession(null);
        setAuthReady(true);
        return;
      }
      setUnverifiedUser(null);

      await testConnection().catch(() => false);
      const idToken = await user.getIdToken(forceRefreshToken);

      let me: {
        uid: string;
        email: string;
        displayName: string;
        isConfiguredOwner: boolean;
      } | null = null;

      // Prefer server-side RS256 ID token verification when the Express API is reachable.
      // Shared/static hosts (such as ais-pre-* preview or Vercel static) return 404/HTML with no /api backend;
      // in that case, fall back to Firebase Auth + Cloud Firestore Security Rules verification.
      let serverRejection: string | null = null;
      try {
        const meResp = await fetch('/api/auth/me', {
          headers: { Authorization: `Bearer ${idToken}` },
        });
        const contentType = meResp.headers.get('content-type') || '';
        const isJson = contentType.includes('application/json');

        if (meResp.ok && isJson) {
          me = (await meResp.json()) as {
            uid: string;
            email: string;
            displayName: string;
            isConfiguredOwner: boolean;
          };
        } else if (!meResp.ok && isJson && (meResp.status === 401 || meResp.status === 403)) {
          const errData = (await meResp.json().catch(() => ({}))) as { error?: string };
          serverRejection = errData.error || 'အကောင့်အတည်ပြုမရပါ။ ပြန်လည်ဝင်ရောက်ပါ။';
        }
      } catch {
        // Network/404/static host: continue to Firestore rules-backed identity check
      }
      if (serverRejection) {
        throw new Error(serverRejection);
      }

      if (!me) {
        const normalizedEmail = user.email.trim().toLowerCase();
        me = {
          uid: user.uid,
          email: normalizedEmail,
          displayName: user.displayName?.trim() || normalizedEmail,
          isConfiguredOwner: normalizedEmail === BOOTSTRAPPED_OWNER_EMAIL,
        };
      }

      let resolvedRole: 'owner' | 'cashier' | null = me.isConfiguredOwner ? 'owner' : null;
      if (!resolvedRole) {
        const staffMatch = await lookupStaffRole(me.email);
        if (staffMatch && staffMatch.active) {
          resolvedRole = staffMatch.role;
        }
      }

      if (!resolvedRole) {
        setAuthError(
          `${me.email} သည် ဤဆိုင်၏ ခွင့်ပြုထားသော ဝန်ထမ်းစာရင်းတွင် မပါဝင်ပါ။ ဆိုင်ပိုင်ရှင်ထံ ဆက်သွယ်၍ အီးမေးလ် ထည့်သွင်းခိုင်းပါ။`
        );
        await signOut(auth);
        setSession(null);
        setAuthReady(true);
        return;
      }

      if (resolvedRole === 'owner') {
        await ensureLiveStoreInitialized(me.email, true);
      }

      setSession({
        uid: me.uid,
        email: me.email,
        displayName: me.displayName,
        role: resolvedRole,
        mode: 'live',
        idToken,
      });
      setAuthInfo('');
      setActiveTab('pos');
    } catch (err) {
      let msg = err instanceof Error ? err.message : 'ဝင်ရောက်ခွင့် စစ်ဆေးရာတွင် အမှားဖြစ်ပေါ်နေပါသည်။';
      try {
        const parsed = JSON.parse(msg) as { error?: string };
        if (parsed?.error) {
          msg = parsed.error.includes('Missing or insufficient permissions')
            ? 'Firestore ခွင့်ပြုချက် မရှိသေးပါ။ ဆိုင်ပိုင်ရှင် အကောင့်ဖြင့် ဝင်ရောက်မှုနှင့် Security Rules ကို စစ်ဆေးပါ။'
            : parsed.error;
        }
      } catch {
        // plain message
      }
      setAuthError(msg);
      setSession(null);
    } finally {
      setAuthReady(true);
    }
  }, []);

  // Listen to Firebase Auth state (only in live mode when configured)
  useEffect(() => {
    if (!hasValidFirebaseConfig || !auth) {
      setAuthReady(true);
      return;
    }
    const firebaseAuth = auth;
    const unsub = onAuthStateChanged(firebaseAuth, async (user) => {
      if (!user) {
        setUnverifiedUser(null);
        setSession((prev) => (prev?.mode === 'demo' ? prev : null));
        setAuthReady(true);
        return;
      }
      await verifyAndEnterSession(user);
    });
    return unsub;
  }, [verifyAndEnterSession]);

  const handleGoogleSignIn = async () => {
    if (!auth) return;
    setAuthError('');
    setAuthInfo('');
    setUnauthorizedDomain('');
    setDomainCopied(false);
    setAuthBusy(true);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      const info = getAuthErrorInfo(err);
      setAuthError(info.message);
      setUnauthorizedDomain(info.unauthorizedDomain ?? '');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleEmailAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!auth) return;
    const email = emailInput.trim();
    const password = passwordInput;
    setAuthError('');
    setAuthInfo('');
    setUnauthorizedDomain('');

    if (!email) {
      setAuthError('အီးမေးလ် ထည့်သွင်းပါ။');
      return;
    }
    if (password.length < 6) {
      setAuthError('စကားဝှက်သည် အနည်းဆုံး ၆ လုံး ရှိရပါမည်။');
      return;
    }
    if (authMode === 'signup' && password !== confirmPasswordInput) {
      setAuthError('စကားဝှက် နှစ်ခု တူညီခြင်း မရှိပါ။ ပြန်လည်စစ်ဆေးပါ။');
      return;
    }

    setAuthBusy(true);
    try {
      if (authMode === 'signup') {
        const cred = await createUserWithEmailAndPassword(auth, email, password);
        if (displayNameInput.trim()) {
          await updateProfile(cred.user, { displayName: displayNameInput.trim() }).catch(() => undefined);
        }
        await sendEmailVerification(cred.user).catch(() => undefined);
        setUnverifiedUser(cred.user);
        setAuthInfo('အကောင့်ဖွင့်ပြီးပါပြီ။ သင့်အီးမေးလ်ထဲသို့ အတည်ပြုလင့်ခ် ပို့ပေးထားပါသည်။');
        setPasswordInput('');
        setConfirmPasswordInput('');
      } else {
        const cred = await signInWithEmailAndPassword(auth, email, password);
        if (!cred.user.emailVerified) {
          setUnverifiedUser(cred.user);
          setAuthInfo('ဝင်ရောက်နိုင်ရန် အီးမေးလ်ကို အရင်အတည်ပြုပေးပါ။');
        }
      }
    } catch (err) {
      const info = getAuthErrorInfo(err);
      setAuthError(info.message);
      setUnauthorizedDomain(info.unauthorizedDomain ?? '');
    } finally {
      setAuthBusy(false);
    }
  };

  const handlePasswordReset = async () => {
    if (!auth) return;
    const email = emailInput.trim();
    setAuthError('');
    setAuthInfo('');
    if (!email) {
      setAuthError('စကားဝှက် ပြန်လည်သတ်မှတ်ရန် အီးမေးလ်ကို အရင်ရိုက်ထည့်ပါ။');
      return;
    }
    setAuthBusy(true);
    try {
      await sendPasswordResetEmail(auth, email);
      setAuthInfo(`${email} သို့ စကားဝှက်ပြန်လည်သတ်မှတ်သည့် လင့်ခ်ကို ပို့ပေးပြီးပါပြီ။`);
    } catch (err) {
      setAuthError(getAuthErrorInfo(err).message);
    } finally {
      setAuthBusy(false);
    }
  };

  const handleResendVerification = async () => {
    if (!unverifiedUser) return;
    setAuthError('');
    setAuthInfo('');
    setAuthBusy(true);
    try {
      await sendEmailVerification(unverifiedUser);
      setAuthInfo('အတည်ပြုလင့်ခ်ကို အီးမေးလ်သို့ ပြန်လည်ပို့ပေးပြီးပါပြီ။ Inbox/Spam ကို စစ်ဆေးပါ။');
    } catch (err) {
      setAuthError(getAuthErrorInfo(err).message);
    } finally {
      setAuthBusy(false);
    }
  };

  const handleCheckEmailVerified = async () => {
    if (!unverifiedUser) return;
    setAuthError('');
    setAuthInfo('');
    setAuthBusy(true);
    try {
      await unverifiedUser.reload();
      if (!unverifiedUser.emailVerified) {
        setAuthError('အီးမေးလ်ကို အတည်ပြုမပြီးသေးပါ။ အီးမေးလ်ထဲမှ လင့်ခ်ကို နှိပ်ပြီးမှ ပြန်စစ်ဆေးပါ။');
        return;
      }
      await verifyAndEnterSession(unverifiedUser, true);
    } catch (err) {
      setAuthError(getAuthErrorInfo(err).message);
    } finally {
      setAuthBusy(false);
    }
  };

  const handleCopyDomain = async () => {
    if (!unauthorizedDomain) return;
    try {
      await navigator.clipboard.writeText(unauthorizedDomain);
      setDomainCopied(true);
      setTimeout(() => setDomainCopied(false), 2000);
    } catch {
      setDomainCopied(false);
    }
  };

  const handleEnterDemo = () => {
    setAuthError('');
    setAuthInfo('');
    setUnauthorizedDomain('');
    setUnverifiedUser(null);
    setSession({
      uid: 'demo-owner',
      email: 'demo@saingsayin.local',
      displayName: 'ဆိုင်ပိုင်ရှင် (စမ်းသပ်)',
      role: 'owner',
      mode: 'demo',
    });
    setActiveTab('pos');
    setCart([]);
    setPosCustomerId(null);
  };

  const handleSignOut = async () => {
    setMenuOpen(false);
    if ((session?.mode === 'live' || unverifiedUser) && auth) {
      await signOut(auth);
    }
    setUnverifiedUser(null);
    setSession(null);
    setSnapshot(null);
    setCart([]);
    setPosCustomerId(null);
    setCreditPdfCustomerId(null);
  };

  const handleResetDemo = async () => {
    resetDemoStore();
    setMenuOpen(false);
    setCart([]);
    setPosCustomerId(null);
    if (repository) {
      await refreshData(repository);
      showToast('စမ်းသပ်ဒေတာကို မူလအတိုင်း ပြန်လည်စတင်ပြီးပါပြီ။');
    }
  };

  const handleSaleSubmit = async (payload: {
    idempotencyKey: string;
    customerId: string | null;
    paymentMode: PaymentMode;
    paymentMethod: PaymentMethod;
    paidAtCheckoutKyat: number;
    cashTenderedKyat: number;
    lines: Array<{ productId: string; qtyMilli: number }>;
    note: string;
  }) => {
    if (!repository || !session) throw new Error('စနစ်အဆင်သင့်မဖြစ်သေးပါ။');
    const result = await repository.postSale({
      ...payload,
      actorUid: session.uid,
      actorName: session.displayName,
    });
    await refreshData(repository);
    setPrintStatement(null);
    setReceiptPreview({ kind: 'invoice', data: result.invoice, isReprint: result.duplicate });
    showToast(
      result.duplicate
        ? `ဤဘောက်ချာ (${result.invoice.invoiceNumber}) သိမ်းဆည်းပြီးသားဖြစ်ပါသည်။`
        : `အရောင်းဘောက်ချာ ${result.invoice.invoiceNumber} သိမ်းဆည်းပြီးပါပြီ။`
    );
  };

  const handleRepaymentSubmit = async (payload: {
    idempotencyKey: string;
    customerId: string;
    amountKyat: number;
    method: PaymentMethod;
    reference: string;
    note: string;
  }) => {
    if (!repository || !session) throw new Error('စနစ်အဆင်သင့်မဖြစ်သေးပါ။');
    const result = await repository.postRepayment({
      ...payload,
      actorUid: session.uid,
      actorName: session.displayName,
    });
    await refreshData(repository);
    setPrintStatement(null);
    setCreditPdfCustomerId(null);
    setReceiptPreview({ kind: 'payment', data: result.payment, isReprint: result.duplicate });
    showToast(`အကြွေးဆပ်ငွေ ${result.payment.receiptNumber} လက်ခံပြီးပါပြီ။`);
  };

  const handlePrintA4 = (stmt: MonthlyCustomerStatement) => {
    setCreditPdfCustomerId(null);
    setReceiptPreview(null);
    setPrintStatement(stmt);
    setTimeout(() => triggerBrowserPrint('a4', `${stmt.customer.code}-${stmt.monthKey}-statement`), 60);
  };

  const handleOpenCreditPdf = (customer: Customer) => {
    setPrintStatement(null);
    setReceiptPreview(null);
    setCreditPdfCustomerId(customer.id);
  };

  // --- Loading Auth Gate ---
  if (!authReady) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="text-sm text-slate-600">ဆိုင်စာရင်း စတင်ဖွင့်လှစ်နေပါသည်...</div>
      </div>
    );
  }

  // --- Email Verification Gate (for newly created Email/Password accounts) ---
  if (!session && unverifiedUser) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
        <div className="max-w-md w-full bg-white border border-slate-200 rounded-xl p-6 sm:p-8 space-y-5">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-full bg-teal-50 flex items-center justify-center shrink-0">
              <MailCheck className="w-5 h-5 text-teal-700" />
            </div>
            <div className="space-y-1">
              <h1 className="text-lg font-bold text-slate-900">အီးမေးလ် အတည်ပြုရန် လိုအပ်ပါသည်</h1>
              <p className="text-xs text-slate-600 leading-relaxed">
                <span className="font-mono font-medium text-slate-900">{unverifiedUser.email}</span>{' '}
                ထဲသို့ အတည်ပြုလင့်ခ် ပို့ပေးထားပါသည်။ Inbox သို့မဟုတ် Spam တွင် ဝင်ရောက်နှိပ်ပြီးမှ အောက်ပါခလုတ်ကို နှိပ်ပါ။
              </p>
            </div>
          </div>

          {authInfo && (
            <div className="p-3 bg-teal-50 border border-teal-200 rounded-lg text-xs text-teal-900 leading-relaxed">
              {authInfo}
            </div>
          )}

          {authError && (
            <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-900 leading-relaxed">
              {authError}
            </div>
          )}

          <div className="space-y-2.5">
            <button
              type="button"
              disabled={authBusy}
              onClick={handleCheckEmailVerified}
              className="w-full py-3 px-4 bg-teal-700 text-white rounded-lg text-sm font-semibold hover:bg-teal-800 transition-colors disabled:opacity-50"
            >
              {authBusy ? 'စစ်ဆေးနေပါသည်...' : 'အတည်ပြုပြီးပါပြီ (ပြန်စစ်ဆေးမည်)'}
            </button>
            <button
              type="button"
              disabled={authBusy}
              onClick={handleResendVerification}
              className="w-full py-2.5 px-4 bg-white border border-slate-300 text-slate-800 rounded-lg text-sm font-medium hover:bg-slate-50 disabled:opacity-50"
            >
              အတည်ပြုလင့်ခ် ပြန်ပို့မည်
            </button>
            <button
              type="button"
              onClick={handleSignOut}
              className="w-full py-2 px-4 text-xs text-slate-500 hover:text-slate-800"
            >
              အခြားအကောင့်ဖြင့် ဝင်ရောက်မည် (ထွက်မည်)
            </button>
          </div>
        </div>
      </div>
    );
  }

  // --- Sign-In / Sign-Up Gate ---
  if (!session) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
        <div className="max-w-md w-full bg-white border border-slate-200 rounded-xl p-6 sm:p-8 space-y-5">
          <div className="space-y-1.5">
            <h1 className="text-2xl font-bold text-slate-900">ဆိုင်စာရင်း</h1>
            <p className="text-sm text-slate-600">
              မြန်မာကုန်စုံဆိုင်သုံး အကြွေးစာရင်း၊ အရောင်းဘောက်ချာနှင့် လချုပ်စာရင်းစနစ်
            </p>
          </div>

          {!hasValidFirebaseConfig && (
            <div className="p-4 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-900 space-y-2 leading-relaxed">
              <div className="font-semibold">Firebase ချိတ်ဆက်မှု မပြည့်စုံသေးပါ</div>
              <p>
                အမှန်တကယ် ဒေတာသိမ်းဆည်းရန် <span className="font-mono">firebase-applet-config.json</span> ဖိုင်နှင့် Authentication / Cloud Firestore စနစ်ကို ချိတ်ဆက်ပေးရပါမည်။ ချိတ်ဆက်မှုမပြီးမချင်း အရောင်းအမှန် သိမ်းဆည်းခြင်းကို ပိတ်ထားပါသည်။
              </p>
            </div>
          )}

          {authInfo && (
            <div className="p-3 bg-teal-50 border border-teal-200 rounded-lg text-xs text-teal-900 leading-relaxed">
              {authInfo}
            </div>
          )}

          {authError && (
            <div className="p-3.5 bg-red-50 border border-red-200 rounded-lg text-xs text-red-900 leading-relaxed space-y-2.5">
              <div className="font-semibold text-red-800">{authError}</div>
              {unauthorizedDomain && (
                <div className="space-y-2 pt-1 border-t border-red-200/80">
                  <p className="text-red-800/90">
                    Firebase Console → Authentication → Settings → Authorized domains တွင် အောက်ပါလိပ်စာကို ထည့်သွင်းပြီး စာမျက်နှာကို ပြန်ဖွင့်ပါ။
                  </p>
                  <div className="flex items-center gap-2 bg-white border border-red-200 rounded-md px-2.5 py-2">
                    <code className="font-mono text-[11px] text-slate-900 break-all flex-1 select-all">
                      {unauthorizedDomain}
                    </code>
                    <button
                      type="button"
                      onClick={handleCopyDomain}
                      className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded shrink-0"
                    >
                      {domainCopied ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-teal-700" />
                          ကူးပြီး
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5" />
                          ကူးယူ
                        </>
                      )}
                    </button>
                  </div>
                  {firebaseProjectId && (
                    <a
                      href={`https://console.firebase.google.com/project/${firebaseProjectId}/authentication/settings`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-block text-[11px] font-medium text-teal-800 underline hover:text-teal-900"
                    >
                      Firebase Authorized domains စာမျက်နှာ ဖွင့်ရန် ({firebaseProjectId})
                    </a>
                  )}
                </div>
              )}
            </div>
          )}

          {hasValidFirebaseConfig && (
            <div className="space-y-4">
              {/* Sign In / Sign Up Mode Toggle */}
              <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-lg text-xs font-medium">
                <button
                  type="button"
                  onClick={() => {
                    setAuthMode('signin');
                    setAuthError('');
                    setAuthInfo('');
                  }}
                  className={`py-2 rounded-md transition-colors ${
                    authMode === 'signin'
                      ? 'bg-white text-slate-900 shadow-sm font-semibold'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  ဝင်ရောက်မည်
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAuthMode('signup');
                    setAuthError('');
                    setAuthInfo('');
                  }}
                  className={`py-2 rounded-md transition-colors ${
                    authMode === 'signup'
                      ? 'bg-white text-slate-900 shadow-sm font-semibold'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  အကောင့်အသစ်ဖွင့်မည်
                </button>
              </div>

              <form onSubmit={handleEmailAuthSubmit} className="space-y-3">
                {authMode === 'signup' && (
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">အမည်</label>
                    <input
                      type="text"
                      value={displayNameInput}
                      onChange={(e) => setDisplayNameInput(e.target.value)}
                      placeholder="ဥပမာ - ဦးမောင်မောင်"
                      autoComplete="name"
                      className="w-full px-3 py-2.5 border border-slate-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-teal-600"
                    />
                  </div>
                )}

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">အီးမေးလ်</label>
                  <input
                    type="email"
                    required
                    value={emailInput}
                    onChange={(e) => setEmailInput(e.target.value)}
                    placeholder="name@example.com"
                    autoComplete="email"
                    className="w-full px-3 py-2.5 border border-slate-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-teal-600"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    စကားဝှက် (အနည်းဆုံး ၆ လုံး)
                  </label>
                  <div className="relative">
                    <input
                      type={showPassword ? 'text' : 'password'}
                      required
                      minLength={6}
                      value={passwordInput}
                      onChange={(e) => setPasswordInput(e.target.value)}
                      placeholder="••••••••"
                      autoComplete={authMode === 'signup' ? 'new-password' : 'current-password'}
                      className="w-full pl-3 pr-10 py-2.5 border border-slate-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-teal-600"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      aria-label={showPassword ? 'စကားဝှက် ဖျောက်ရန်' : 'စကားဝှက် ကြည့်ရန်'}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-700 p-1"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                {authMode === 'signup' && (
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      စကားဝှက် ပြန်ရိုက်ပါ
                    </label>
                    <input
                      type={showPassword ? 'text' : 'password'}
                      required
                      minLength={6}
                      value={confirmPasswordInput}
                      onChange={(e) => setConfirmPasswordInput(e.target.value)}
                      placeholder="••••••••"
                      autoComplete="new-password"
                      className="w-full px-3 py-2.5 border border-slate-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-teal-600"
                    />
                  </div>
                )}

                {authMode === 'signin' && (
                  <div className="flex justify-end">
                    <button
                      type="button"
                      disabled={authBusy}
                      onClick={handlePasswordReset}
                      className="text-xs text-teal-700 hover:text-teal-900 hover:underline disabled:opacity-50"
                    >
                      စကားဝှက် မေ့နေပါသလား?
                    </button>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={authBusy}
                  className="w-full py-3 px-4 bg-teal-700 text-white rounded-lg text-sm font-semibold hover:bg-teal-800 transition-colors disabled:opacity-50"
                >
                  {authBusy
                    ? 'ဆောင်ရွက်နေပါသည်...'
                    : authMode === 'signup'
                      ? 'အကောင့်အသစ်ဖွင့်မည်'
                      : 'အီးမေးလ်ဖြင့် ဝင်ရောက်မည်'}
                </button>
              </form>

              <div className="relative flex items-center py-0.5">
                <div className="flex-grow border-t border-slate-200" />
                <span className="shrink-0 mx-3 text-[11px] text-slate-400">သို့မဟုတ်</span>
                <div className="flex-grow border-t border-slate-200" />
              </div>

              <button
                type="button"
                disabled={authBusy}
                onClick={handleGoogleSignIn}
                className="w-full py-2.5 px-4 bg-white border border-slate-300 text-slate-800 rounded-lg text-sm font-medium hover:bg-slate-50 transition-colors disabled:opacity-50"
              >
                Google အကောင့်ဖြင့် ဝင်ရောက်မည်
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={handleEnterDemo}
            className="w-full py-2.5 px-4 bg-slate-50 border border-slate-200 text-slate-700 rounded-lg text-xs font-medium hover:bg-slate-100 transition-colors"
          >
            စမ်းသပ်မုဒ်ဖြင့် စမ်းကြည့်ရန် (Demo Data)
          </button>

          <p className="text-xs text-slate-500 leading-relaxed">
            သတ်မှတ်ထားသော ဆိုင်ပိုင်ရှင်နှင့် ခွင့်ပြုပြီးသား အရောင်းဝန်ထမ်းများသာ အမှန်တကယ် စာရင်းထဲ ဝင်ရောက်နိုင်ပါသည်။ အကောင့်အသစ်ဖွင့်ပြီးပါက အီးမေးလ်ကို အတည်ပြုပေးရပါမည်။
          </p>
        </div>
      </div>
    );
  }

  const settings = snapshot?.settings ?? {
    storeId: 'main-store',
    shopName: 'ဆိုင်စာရင်း',
    phone: '',
    address: '',
    receiptFooter: '',
    updatedAtMs: Date.now(),
    updatedBy: 'system',
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      {/* Offline Banner */}
      {offline && (
        <div className="bg-red-700 text-white text-xs py-2 px-4 text-center flex items-center justify-center gap-2 no-print">
          <WifiOff className="w-4 h-4 shrink-0" />
          <span>အင်တာနက်ချိတ်ဆက်မှု ပြတ်နေပါသည်။ လက်ရှိစာရင်းကို သိမ်းထားပေးပြီး အရောင်းအတည်ပြုမှုကို ခေတ္တပိတ်ထားပါသည်။</span>
        </div>
      )}

      {/* Clearly Marked Isolated Demo Mode Banner */}
      {session.mode === 'demo' && (
        <div className="bg-amber-50 border-b border-amber-200 text-amber-900 text-xs py-1.5 px-4 text-center no-print">
          စမ်းသပ်မုဒ် (Demo Mode) — ဤဒေတာများသည် အမှန်တကယ် ဆိုင်စာရင်းနှင့် သီးခြားခွဲထားသော စမ်းသပ်ဒေတာများသာ ဖြစ်ပါသည်။
        </div>
      )}

      {/* Clean 3-Zone Top Navigation Bar */}
      <header className="sticky top-0 z-40 bg-white border-b border-slate-200 no-print">
        <div className="max-w-[1440px] mx-auto px-4 lg:px-6 h-14 flex items-center justify-between gap-4 sm:gap-8">
          {/* Zone 1: Single-element brand wordmark */}
          <button
            type="button"
            onClick={() => setActiveTab('pos')}
            className="text-base sm:text-lg font-bold text-slate-900 whitespace-nowrap shrink-0 truncate max-w-[180px]"
          >
            {settings.shopName}
          </button>

          {/* Zone 2: 4 concise single-line nav links (desktop) */}
          <nav className="hidden md:flex items-center gap-6 text-sm font-medium">
            {(
              [
                ['pos', 'အရောင်း'],
                ['customers', 'ဖောက်သည်များ'],
                ['products', 'ကုန်ပစ္စည်းများ'],
                ['statements', 'လချုပ်စာရင်း'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setActiveTab(key)}
                className={`py-4 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                  activeTab === key
                    ? 'border-teal-700 text-teal-800 font-semibold'
                    : 'border-transparent text-slate-600 hover:text-slate-900'
                }`}
              >
                {label}
              </button>
            ))}
          </nav>

          {/* Zone 3: Small Settings / Owner Menu */}
          <div className="relative shrink-0" ref={menuRef}>
            <button
              type="button"
              onClick={() => setMenuOpen((o) => !o)}
              aria-label="မီနူး"
              className="inline-flex items-center gap-2 px-3 py-2 border border-slate-200 rounded-lg text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
            >
              <span className="hidden sm:inline max-w-[120px] truncate">{session.displayName}</span>
              <Menu className="w-4 h-4 shrink-0" />
            </button>

            {menuOpen && (
              <div className="animate-settle absolute right-0 mt-2 w-56 bg-white border border-slate-200 rounded-xl shadow-sm py-1.5 z-50 text-sm">
                <div className="px-3.5 py-2 border-b border-slate-100 text-xs">
                  <div className="font-semibold text-slate-900 truncate">{session.displayName}</div>
                  <div className="text-slate-500 truncate">{session.email}</div>
                  <div className="text-teal-700 font-medium mt-0.5">
                    {session.role === 'owner' ? 'ဆိုင်ပိုင်ရှင်' : 'အရောင်းဝန်ထမ်း'}
                    {session.mode === 'demo' ? ' · စမ်းသပ်မုဒ်' : ''}
                  </div>
                </div>
                {session.role === 'owner' && (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        setMenuOpen(false);
                        setSettingsOpen(true);
                      }}
                      className="w-full text-left px-3.5 py-2 hover:bg-slate-50 text-slate-800"
                    >
                      ဆိုင်အပြင်အဆင်
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setMenuOpen(false);
                        setStaffOpen(true);
                      }}
                      className="w-full text-left px-3.5 py-2 hover:bg-slate-50 text-slate-800"
                    >
                      ဝန်ထမ်းစီမံခန့်ခွဲမှု
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    setGuideOpen(true);
                  }}
                  className="w-full text-left px-3.5 py-2 hover:bg-slate-50 text-slate-800"
                >
                  စတင်အသုံးပြုနည်း လမ်းညွှန်
                </button>
                {session.mode === 'demo' && (
                  <button
                    type="button"
                    onClick={handleResetDemo}
                    className="w-full text-left px-3.5 py-2 hover:bg-slate-50 text-amber-800 inline-flex items-center gap-2"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    စမ်းသပ်ဒေတာ ပြန်လည်စတင်ရန်
                  </button>
                )}
                <div className="border-t border-slate-100 mt-1 pt-1">
                  <button
                    type="button"
                    onClick={handleSignOut}
                    className="w-full text-left px-3.5 py-2 hover:bg-red-50 text-red-700"
                  >
                    {session.mode === 'demo' ? 'စမ်းသပ်မုဒ်မှ ထွက်မည်' : 'ထွက်မည်'}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Mobile Nav Row */}
        <nav className="md:hidden flex border-t border-slate-100 bg-white overflow-x-auto">
          {(
            [
              ['pos', 'အရောင်း'],
              ['customers', 'ဖောက်သည်'],
              ['products', 'ပစ္စည်း'],
              ['statements', 'လချုပ်'],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setActiveTab(key)}
              className={`flex-1 py-2.5 px-2 text-xs font-medium whitespace-nowrap border-b-2 ${
                activeTab === key
                  ? 'border-teal-700 text-teal-800 font-semibold'
                  : 'border-transparent text-slate-600'
              }`}
            >
              {label}
            </button>
          ))}
        </nav>
      </header>

      {/* Main Content */}
      <main className="no-print">
        {dataError && (
          <div className="max-w-[1440px] mx-auto px-4 lg:px-6 pt-4">
            <div className="p-3.5 bg-red-50 border border-red-200 rounded-lg text-sm text-red-800 flex items-center justify-between gap-3">
              <span>{dataError}</span>
              <button
                type="button"
                onClick={() => repository && refreshData(repository)}
                className="px-3 py-1.5 bg-white border border-red-300 rounded text-xs font-medium whitespace-nowrap"
              >
                ပြန်စမ်းမည်
              </button>
            </div>
          </div>
        )}

        {loadingData && !snapshot ? (
          <div className="max-w-[1440px] mx-auto px-4 lg:px-6 py-16 text-center text-sm text-slate-500">
            စာရင်းဒေတာများ ရယူနေပါသည်...
          </div>
        ) : snapshot ? (
          <>
            {activeTab === 'pos' && (
              <PosView
                categories={snapshot.categories}
                products={snapshot.products}
                customers={snapshot.customers}
                cart={cart}
                setCart={setCart}
                selectedCustomerId={posCustomerId}
                setSelectedCustomerId={setPosCustomerId}
                onQuickAddCustomer={() => setCustomerModal({ open: true, editing: null, selectInPos: true })}
                onCollectRepayment={(c) => setRepaymentCustomer(c)}
                onSubmitSale={handleSaleSubmit}
                offline={offline}
                postingBlockedReason={null}
              />
            )}

            {activeTab === 'customers' && (
              <CustomersView
                customers={snapshot.customers}
                ledgerEvents={snapshot.ledgerEvents}
                invoices={snapshot.invoices}
                payments={snapshot.payments}
                role={session.role}
                onAddCustomer={() => setCustomerModal({ open: true, editing: null })}
                onEditCustomer={(c) => setCustomerModal({ open: true, editing: c })}
                onToggleArchive={async (c) => {
                  if (!repository) return;
                  await repository.updateCustomer({
                    id: c.id,
                    name: c.name,
                    phone: c.phone,
                    address: c.address,
                    notes: c.notes,
                    archived: !c.archived,
                  });
                  await refreshData(repository);
                  showToast(c.archived ? 'ဖောက်သည် ပြန်ဖွင့်ပြီးပါပြီ။' : 'ဖောက်သည် သိမ်းဆည်းပြီးပါပြီ။');
                }}
                onCollectRepayment={(c) => setRepaymentCustomer(c)}
                onEnterOpeningBalance={(c) => setOpeningCustomer(c)}
                onViewStatement={(c) => {
                  setStatementCustomerId(c.id);
                  setActiveTab('statements');
                }}
                onExportCreditPdf={handleOpenCreditPdf}
                onStartSaleForCustomer={(c) => {
                  setPosCustomerId(c.id);
                  setActiveTab('pos');
                }}
                onReprintInvoice={(inv: Invoice) => {
                  setPrintStatement(null);
                  setCreditPdfCustomerId(null);
                  setReceiptPreview({ kind: 'invoice', data: inv, isReprint: true });
                }}
                onReprintPayment={(pay: Payment) => {
                  setPrintStatement(null);
                  setCreditPdfCustomerId(null);
                  setReceiptPreview({ kind: 'payment', data: pay, isReprint: true });
                }}
                onReverse={(targetType, targetId, label) => setReversalTarget({ targetType, targetId, label })}
              />
            )}

            {activeTab === 'products' && (
              <ProductsView
                categories={snapshot.categories}
                products={snapshot.products}
                movements={snapshot.stockMovements}
                role={session.role}
                offline={offline}
                onSaveCategory={async (input) => {
                  if (!repository) return;
                  await repository.saveCategory(input);
                  await refreshData(repository);
                  showToast('အမျိုးအစား သိမ်းဆည်းပြီးပါပြီ။');
                }}
                onSaveProduct={async (input) => {
                  if (!repository) return;
                  await repository.saveProduct(input, { uid: session.uid, name: session.displayName });
                  await refreshData(repository);
                  showToast('ကုန်ပစ္စည်း သိမ်းဆည်းပြီးပါပြီ။');
                }}
                onAdjustStock={async (payload) => {
                  if (!repository) return;
                  await repository.postStockAdjustment({
                    ...payload,
                    actorUid: session.uid,
                    actorName: session.displayName,
                  });
                  await refreshData(repository);
                  showToast('လက်ကျန်စာရင်း ပြင်ဆင်ပြီးပါပြီ။');
                }}
              />
            )}

            {activeTab === 'statements' && (
              <StatementsView
                settings={settings}
                session={session}
                customers={snapshot.customers}
                ledgerEvents={snapshot.ledgerEvents}
                invoices={snapshot.invoices}
                payments={snapshot.payments}
                selectedCustomerId={statementCustomerId}
                onSelectCustomerId={setStatementCustomerId}
                onPrintA4Statement={handlePrintA4}
                onExportCreditPdf={handleOpenCreditPdf}
                onReprintInvoice={(inv: Invoice) => {
                  setPrintStatement(null);
                  setCreditPdfCustomerId(null);
                  setReceiptPreview({ kind: 'invoice', data: inv, isReprint: true });
                }}
                onReprintPayment={(pay: Payment) => {
                  setPrintStatement(null);
                  setCreditPdfCustomerId(null);
                  setReceiptPreview({ kind: 'payment', data: pay, isReprint: true });
                }}
              />
            )}
          </>
        ) : null}
      </main>

      {/* Modals */}
      {customerModal.open && snapshot && (
        <CustomerFormModal
          existingCustomers={snapshot.customers}
          editing={customerModal.editing}
          onClose={() => setCustomerModal({ open: false, editing: null })}
          disabled={offline}
          onSubmit={async (data) => {
            if (!repository) return;
            if (data.id) {
              await repository.updateCustomer({
                id: data.id,
                name: data.name,
                phone: data.phone,
                address: data.address,
                notes: data.notes,
              });
              showToast('ဖောက်သည်အချက်အလက် ပြင်ဆင်ပြီးပါပြီ။');
            } else {
              const created = await repository.createCustomer(
                { name: data.name, phone: data.phone, address: data.address, notes: data.notes },
                session.email
              );
              if (customerModal.selectInPos) {
                setPosCustomerId(created.id);
              }
              showToast(`ဖောက်သည်အသစ် ${created.code} ထည့်သွင်းပြီးပါပြီ။`);
            }
            await refreshData(repository);
          }}
        />
      )}

      {repaymentCustomer && (
        <RepaymentModal
          customer={repaymentCustomer}
          onClose={() => setRepaymentCustomer(null)}
          onSubmit={handleRepaymentSubmit}
          offline={offline}
        />
      )}

      {openingCustomer && (
        <OpeningBalanceModal
          customer={openingCustomer}
          onClose={() => setOpeningCustomer(null)}
          offline={offline}
          onSubmit={async (payload) => {
            if (!repository) return;
            await repository.postOpeningBalance({
              ...payload,
              actorUid: session.uid,
              actorName: session.displayName,
            });
            await refreshData(repository);
            showToast('စာအုပ်ဟောင်း အဖွင့်လက်ကျန် ထည့်သွင်းပြီးပါပြီ။');
          }}
        />
      )}

      {reversalTarget && (
        <ReversalModal
          label={reversalTarget.label}
          onClose={() => setReversalTarget(null)}
          offline={offline}
          onSubmit={async (reason, idempotencyKey) => {
            if (!repository) return;
            const res = await repository.postReversal({
              idempotencyKey,
              targetType: reversalTarget.targetType,
              targetId: reversalTarget.targetId,
              reason,
              actorUid: session.uid,
              actorName: session.displayName,
            });
            await refreshData(repository);
            showToast(`ပယ်ဖျက်စာရင်း ${res.reversalNumber} မှတ်တမ်းတင်ပြီးပါပြီ။`);
          }}
        />
      )}

      {settingsOpen && snapshot && (
        <ShopSettingsModal
          settings={snapshot.settings}
          onClose={() => setSettingsOpen(false)}
          offline={offline}
          onSave={async (next) => {
            if (!repository) return;
            await repository.saveSettings(next, session.email);
            await refreshData(repository);
            showToast('ဆိုင်အချက်အလက် သိမ်းဆည်းပြီးပါပြီ။');
          }}
        />
      )}

      {staffOpen && snapshot && (
        <StaffModal
          staff={snapshot.staff}
          onClose={() => setStaffOpen(false)}
          offline={offline}
          onSave={async (input) => {
            if (!repository) return;
            await repository.saveStaff(input, session.email);
            await refreshData(repository);
            showToast('ဝန်ထမ်းစာရင်း သိမ်းဆည်းပြီးပါပြီ။');
          }}
        />
      )}

      {guideOpen && <OwnerGuideModal onClose={() => setGuideOpen(false)} />}

      {/* 80mm Receipt Preview Modal */}
      {receiptPreview && (
        <Modal
          title={receiptPreview.kind === 'invoice' ? 'အရောင်းဘောက်ချာ (80mm)' : 'ငွေလက်ခံဘောက်ချာ (80mm)'}
          onClose={() => setReceiptPreview(null)}
          maxWidthClass="max-w-sm"
        >
          <div className="space-y-4">
            <div className="p-3 border border-slate-200 rounded-lg bg-white">
              <ReceiptContent settings={settings} receipt={receiptPreview} />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setReceiptPreview(null)}
                className="px-4 py-2 border border-slate-300 rounded-lg text-sm text-slate-700"
              >
                ပိတ်မည်
              </button>
              <button
                type="button"
                onClick={() => {
                  setPrintStatement(null);
                  setTimeout(() => triggerBrowserPrint('receipt'), 40);
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 bg-teal-700 text-white rounded-lg text-sm font-medium hover:bg-teal-800"
              >
                <Printer className="w-4 h-4" />
                ပရင့်ထုတ်မည်
              </button>
            </div>
          </div>
        </Modal>
      )}

      {/* Customer Total Credit PDF Preview Modal */}
      {activeCreditPdfStatement && (
        <Modal
          title={`ဖောက်သည် အကြွေးစာရင်း PDF · ${activeCreditPdfStatement.customer.code} ${activeCreditPdfStatement.customer.name}`}
          onClose={() => setCreditPdfCustomerId(null)}
          maxWidthClass="max-w-3xl"
        >
          <div className="space-y-4">
            <div className="text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2">
              အောက်ပါ ခလုတ်ကို နှိပ်ပြီး ပရင့်ဝင်းဒိုးထဲတွင် <span className="font-semibold text-slate-900">Save as PDF</span> ရွေးချယ်၍ PDF ဖိုင်အဖြစ် သိမ်းဆည်းနိုင်ပါသည်။ အကြွေးဆပ်ပြီးတိုင်း လက်ကျန်ငွေသည် အလိုအလျောက် ပြောင်းလဲပါသည်။
            </div>
            <div className="p-4 border border-slate-200 rounded-lg bg-white max-h-[60vh] overflow-y-auto">
              <CustomerCreditPdfContent settings={settings} statement={activeCreditPdfStatement} />
            </div>
            <div className="flex flex-wrap justify-end gap-2">
              <button
                type="button"
                onClick={() => setCreditPdfCustomerId(null)}
                className="px-4 py-2 border border-slate-300 rounded-lg text-sm text-slate-700 hover:bg-slate-50"
              >
                ပိတ်မည်
              </button>
              <button
                type="button"
                onClick={() => {
                  setPrintStatement(null);
                  setReceiptPreview(null);
                  const pdfName = `${activeCreditPdfStatement.customer.code}-${activeCreditPdfStatement.customer.name}-အကြွေးစာရင်း`;
                  setTimeout(() => triggerBrowserPrint('a4', pdfName), 50);
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 bg-teal-700 text-white rounded-lg text-sm font-semibold hover:bg-teal-800"
              >
                <FileDown className="w-4 h-4" />
                PDF သိမ်းမည် / ပရင့်ထုတ်မည်
              </button>
            </div>
          </div>
        </Modal>
      )}

      {/* Toast Feedback */}
      {toast && (
        <div className="fixed bottom-16 lg:bottom-5 left-1/2 -translate-x-1/2 z-50 bg-slate-900 text-white text-xs px-4 py-2.5 rounded-lg shadow-sm inline-flex items-center gap-2 no-print animate-settle max-w-[90vw]">
          <CheckCircle2 className="w-4 h-4 text-teal-400 shrink-0" />
          <span className="truncate">{toast}</span>
        </div>
      )}

      {/* Dedicated Print-Only Mount */}
      <div className="print-only-container">
        {activeCreditPdfStatement ? (
          <CustomerCreditPdfContent settings={settings} statement={activeCreditPdfStatement} />
        ) : printStatement ? (
          <StatementPrintContent settings={settings} statement={printStatement} />
        ) : receiptPreview ? (
          <ReceiptContent settings={settings} receipt={receiptPreview} />
        ) : null}
      </div>
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <MainApp />
    </ErrorBoundary>
  );
}
