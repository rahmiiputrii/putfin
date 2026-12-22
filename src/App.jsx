import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowDownLeft,
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  Check,
  ChevronDown,
  CircleHelp,
  ClipboardPlus,
  Copy,
  Download,
  Eye,
  EyeOff,
  FileSpreadsheet,
  History as HistoryIcon,
  House,
  LayoutDashboard,
  LogOut,
  Moon,
  Pencil,
  Plus,
  Search,
  Settings2,
  Sun,
  Trash2,
  Upload,
  Wallet,
  X,
} from "lucide-react";

// The server runs in UTC (Vercel, Virginia) and stores timestamps in UTC.
// Everything shown in the app uses Jakarta time (WIB).
const appTimeZone = "Asia/Jakarta";
const jakartaDate = new Intl.DateTimeFormat("en-CA", { timeZone: appTimeZone, year: "numeric", month: "2-digit", day: "2-digit" });
const jakartaDateTime = new Intl.DateTimeFormat("id-ID", { timeZone: appTimeZone, day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
const jakartaToday = () => jakartaDate.format(new Date());
const formatWib = (value) => value ? `${jakartaDateTime.format(new Date(value))} WIB` : "";
const todayString = jakartaToday();
const thisMonth = todayString.slice(0, 7);
const currency = new Intl.NumberFormat("id-ID", {
  style: "currency",
  currency: "IDR",
  maximumFractionDigits: 0,
});

function toLocalDate(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function newId() {
  return globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function formatAmountInput(value) {
  return value ? new Intl.NumberFormat("id-ID").format(BigInt(value)) : "";
}

function isValidBackupData(data) {
  const isValidDate = (value) => typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`)) && new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;
  return data && Array.isArray(data.categories) && data.categories.length > 0 && data.categories.length <= 500 && Array.isArray(data.transactions) && data.transactions.length <= 50000
    && data.categories.every((category) => category && typeof category.id === "string" && category.id.length > 0 && typeof category.name === "string" && category.name.trim().length > 0 && Array.isArray(category.items) && category.items.every((item) => typeof item === "string") && (category.type === undefined || ["expense", "income"].includes(category.type)) && (category.color === undefined || /^#[0-9a-f]{6}$/i.test(category.color)))
    && data.transactions.every((transaction) => transaction && typeof transaction.id === "string" && transaction.id.length > 0 && ["expense", "income"].includes(transaction.type) && Number.isSafeInteger(transaction.amount) && transaction.amount > 0 && typeof transaction.category === "string" && transaction.category.length > 0 && isValidDate(transaction.date) && (transaction.note === undefined || typeof transaction.note === "string"));
}

function App() {
  const [store, setStore] = useState(null);
  const [loadError, setLoadError] = useState("");
  const [authReady, setAuthReady] = useState(false);
  const [hasUsers, setHasUsers] = useState(false);
  const [currentUser, setCurrentUser] = useState(null);
  const [familyInfo, setFamilyInfo] = useState(null);
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState("");
  const [theme, setTheme] = useState(() => localStorage.getItem("catatuang-theme") ?? (window.matchMedia?.("(prefers-color-scheme: dark)").matches ? "dark" : "light"));
  const [amountsVisible, setAmountsVisible] = useState(() => localStorage.getItem("catatuang-amounts-visible") === "true");
  const [view, setView] = useState("dashboard");
  const [month, setMonth] = useState(thisMonth);
  const [type, setType] = useState("expense");
  const [amount, setAmount] = useState("");
  const [category, setCategory] = useState("");
  const [date, setDate] = useState(todayString);
  const [note, setNote] = useState("");
  const [editingId, setEditingId] = useState(null);
  const [query, setQuery] = useState("");
  const [typeFilter, setTypeFilter] = useState("all");
  const [categoryView, setCategoryView] = useState("expense");
  const [newCategory, setNewCategory] = useState("");
  const [newCategoryColor, setNewCategoryColor] = useState("#c96b68");
  const [parentCategory, setParentCategory] = useState("");
  const [editingCategoryId, setEditingCategoryId] = useState(null);
  const [categoryNameDraft, setCategoryNameDraft] = useState("");
  const [categoryColorDraft, setCategoryColorDraft] = useState("#c96b68");
  const [editingSubcategory, setEditingSubcategory] = useState(null);
  const [backupBusy, setBackupBusy] = useState(false);
  const [toast, setToast] = useState("");
  const [logTarget, setLogTarget] = useState(null);
  const [logEntries, setLogEntries] = useState(null);
  const backupInputRef = useRef(null);

  useEffect(() => {
    let active = true;
    async function initializeApp() {
      try {
        const statusResponse = await fetch("/api/auth/status");
        if (!statusResponse.ok) throw new Error("Server autentikasi tidak tersedia.");
        const status = await statusResponse.json();
        if (!active) return;
        setHasUsers(status.hasUsers);

        const sessionResponse = await fetch("/api/auth/me");
        if (!sessionResponse.ok) throw new Error("Sesi tidak dapat diperiksa.");
        const session = await sessionResponse.json();
        if (!session.user) return;
        const dataResponse = await fetch("/api/data");
        if (!dataResponse.ok) throw new Error("Data keluarga tidak dapat dibaca.");
        const data = await dataResponse.json();
        const familyResponse = await fetch("/api/family");
        if (!familyResponse.ok) throw new Error("Grup keluarga tidak dapat dibaca.");
        const { family } = await familyResponse.json();
        if (active) {
          setCurrentUser(session.user);
          setStore(data);
          setFamilyInfo(family);
        }
      } catch {
        if (active) setLoadError("Server CatatUang tidak tersedia. Jalankan aplikasi dengan npm run dev.");
      } finally {
        if (active) setAuthReady(true);
      }
    }
    initializeApp();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem("catatuang-theme", theme);
  }, [theme]);

  useEffect(() => {
    localStorage.setItem("catatuang-amounts-visible", String(amountsVisible));
  }, [amountsVisible]);

  const categories = store?.categories ?? [];
  const transactions = store?.transactions ?? [];
  const expenseColors = ["#c95f5c", "#dc766c", "#b94d53", "#e28d78", "#a84b50", "#cf7a73", "#d36b60", "#9f454d", "#e39b8d", "#ba625c", "#d9857c"];
  const incomeColors = ["#3f8965", "#65a47b", "#347b67", "#79ad82"];
  const displayCurrency = (value) => amountsVisible ? currency.format(value) : "Rp ••••••";
  const categoryGroups = categories.filter((group) => (group.type ?? "expense") === categoryView);
  const categoryColor = (name) => {
    const group = categories.find((item) => name === item.name || name.startsWith(`${item.name}: `));
    if (!group) return "#c96b68";
    const typePalette = (group.type ?? "expense") === "income" ? incomeColors : expenseColors;
    const index = categories.filter((item) => (item.type ?? "expense") === (group.type ?? "expense")).findIndex((item) => item.id === group.id);
    return group.color || typePalette[index % typePalette.length];
  };
  const monthTransactions = useMemo(
    () => transactions.filter((item) => item.date.startsWith(month)),
    [transactions, month],
  );
  const visibleTransactions = useMemo(() => {
    const normalizedQuery = query.trim().toLocaleLowerCase("id-ID");
    return monthTransactions
      .filter((item) => typeFilter === "all" || item.type === typeFilter)
      .filter((item) => !normalizedQuery || `${item.note} ${item.category}`.toLocaleLowerCase("id-ID").includes(normalizedQuery))
      .sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id));
  }, [monthTransactions, query, typeFilter]);
  const totals = useMemo(() => {
    const income = monthTransactions.filter((item) => item.type === "income");
    const expense = monthTransactions.filter((item) => item.type === "expense");
    const sum = (items) => items.reduce((total, item) => total + item.amount, 0);
    return { income: sum(income), expense: sum(expense), balance: sum(income) - sum(expense), incomeCount: income.length, expenseCount: expense.length };
  }, [monthTransactions]);
  const breakdown = useMemo(() => {
    const grouped = new Map();
    monthTransactions.filter((item) => item.type === "expense").forEach((item) => {
      grouped.set(item.category, (grouped.get(item.category) ?? 0) + item.amount);
    });
    return [...grouped.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5);
  }, [monthTransactions]);

  useEffect(() => {
    if (!toast) return undefined;
    const timeout = window.setTimeout(() => setToast(""), 2500);
    return () => window.clearTimeout(timeout);
  }, [toast]);

  async function saveStore(nextStore, successMessage) {
    setStore(nextStore);
    try {
      const response = await fetch("/api/data", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(nextStore),
      });
      if (!response.ok) throw new Error("Gagal menyimpan.");
      const saved = await response.json();
      setStore({ categories: saved.categories, transactions: saved.transactions });
      if (successMessage) setToast(successMessage);
      return true;
    } catch {
      setStore(store);
      setToast("Gagal menyimpan ke server. Periksa koneksi lalu coba lagi.");
      return false;
    }
  }

  async function authenticate({ username, password, mode, familyCode, familyName }) {
    setAuthBusy(true);
    setAuthError("");
    try {
      const endpoint = mode === "login" ? "/api/auth/login" : "/api/auth/register";
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, password, familyCode, familyName }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Autentikasi gagal.");
      const dataResponse = await fetch("/api/data");
      if (!dataResponse.ok) throw new Error("Data akun tidak dapat dimuat.");
      const data = await dataResponse.json();
      const familyResponse = await fetch("/api/family");
      if (!familyResponse.ok) throw new Error("Grup keluarga tidak dapat dimuat.");
      const { family } = await familyResponse.json();
      setCurrentUser(result.user);
      setHasUsers(true);
      setStore(data);
      setFamilyInfo(family);
      setView("dashboard");
    } catch (error) {
      setAuthError(error.message || "Tidak dapat masuk. Periksa koneksi lalu coba lagi.");
    } finally {
      setAuthBusy(false);
    }
  }

  async function logout() {
    try {
      await fetch("/api/auth/logout", { method: "POST" });
    } finally {
      setCurrentUser(null);
      setFamilyInfo(null);
      setStore(null);
      setHasUsers(true);
      setView("dashboard");
    }
  }

  async function copyInviteCode() {
    if (!familyInfo?.inviteCode) return;
    try {
      await navigator.clipboard.writeText(familyInfo.inviteCode);
      setToast("Kode undangan disalin.");
    } catch {
      setToast(`Kode undangan: ${familyInfo.inviteCode}`);
    }
  }

  function exportBackup() {
    try {
      const backup = { app: "CatatUang", formatVersion: 1, exportedAt: new Date().toISOString(), categories, transactions };
      const blob = new Blob([JSON.stringify(backup, null, 2)], { type: "application/json;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `CatatUang-Cadangan-${todayString}.json`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setToast("Cadangan data berhasil diunduh.");
    } catch (error) {
      console.error("Gagal membuat cadangan data.", error);
      setToast("Cadangan gagal dibuat. Coba lagi.");
    }
  }

  async function restoreBackup(event) {
    const file = event.target.files?.[0];
    if (!file) return;
    setBackupBusy(true);
    try {
      if (file.size > 10 * 1024 * 1024) throw new Error("Berkas cadangan melebihi 10 MB.");
      const backup = JSON.parse(await file.text());
      if (backup.app !== "CatatUang" || backup.formatVersion !== 1 || !isValidBackupData(backup)) {
        throw new Error("Format atau isi cadangan tidak valid.");
      }
      const confirmed = window.confirm(`Pulihkan ${backup.transactions.length} transaksi dan ${backup.categories.length} kategori? Data saat ini akan diganti. Pastikan Anda sudah mengunduh cadangan terbaru.`);
      if (!confirmed) return;
      const saved = await saveStore({ categories: backup.categories, transactions: backup.transactions }, "Data berhasil dipulihkan.");
      if (!saved) return;
      setMonth(thisMonth);
      setQuery("");
      setTypeFilter("all");
      resetForm();
      setView("dashboard");
    } catch (error) {
      setToast(error instanceof SyntaxError ? "Berkas bukan JSON yang valid." : error.message || "Cadangan tidak dapat dipulihkan.");
    } finally {
      event.target.value = "";
      setBackupBusy(false);
    }
  }

  function resetForm() {
    setEditingId(null);
    setType("expense");
    setAmount("");
    setCategory("");
    setDate(jakartaToday());
    setNote("");
  }

  async function submitTransaction(event) {
    event.preventDefault();
    const parsedAmount = Number(amount);
    if (!Number.isSafeInteger(parsedAmount) || parsedAmount <= 0 || !category || !date) {
      setToast("Lengkapi jumlah, kategori, dan tanggal dengan benar.");
      return;
    }
    const transaction = { ...(editingId ? transactions.find((item) => item.id === editingId) : {}), id: editingId ?? newId(), type, amount: parsedAmount, category, date, note: note.trim() };
    const nextTransactions = editingId
      ? transactions.map((item) => item.id === editingId ? transaction : item)
      : [...transactions, transaction];
    await saveStore({ ...store, transactions: nextTransactions }, editingId ? "Perubahan transaksi disimpan." : "Transaksi berhasil dicatat.");
    setMonth(date.slice(0, 7));
    setQuery("");
    setTypeFilter("all");
    resetForm();
  }

  function editTransaction(transaction) {
    setView("entry");
    setEditingId(transaction.id);
    setType(transaction.type);
    setAmount(String(transaction.amount));
    setCategory(transaction.category);
    setDate(transaction.date);
    setNote(transaction.note);
    document.querySelector("#entry-panel")?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  async function deleteTransaction(transaction) {
    if (!window.confirm(`Hapus catatan ${transaction.note || transaction.category} sebesar ${displayCurrency(transaction.amount)}?`)) return;
    await saveStore({ ...store, transactions: transactions.filter((item) => item.id !== transaction.id) }, "Catatan dihapus.");
  }

  async function openTransactionLog(transaction) {
    setLogTarget(transaction);
    setLogEntries(null);
    try {
      const response = await fetch(`/api/transactions/${encodeURIComponent(transaction.id)}/logs`);
      if (!response.ok) throw new Error();
      setLogEntries((await response.json()).logs);
    } catch {
      setLogTarget(null);
      setToast("Log transaksi tidak dapat dibaca.");
    }
  }

  function describeLogChange(entry) {
    if (entry.action !== "update" || !entry.before || !entry.after) return [];
    const labels = { type: "Jenis", amount: "Nominal", category: "Kategori", date: "Tanggal", note: "Catatan" };
    const show = (field, value) => field === "amount" ? currency.format(value) : field === "type" ? (value === "income" ? "Pemasukan" : "Pengeluaran") : value || "—";
    return Object.keys(labels).filter((field) => entry.before[field] !== entry.after[field]).map((field) => `${labels[field]}: ${show(field, entry.before[field])} → ${show(field, entry.after[field])}`);
  }

  async function exportHistory() {
    if (!visibleTransactions.length) {
      setToast("Tidak ada transaksi untuk diekspor.");
      return;
    }
    try {
      const { default: ExcelJS } = await import("exceljs");
      const workbook = new ExcelJS.Workbook();
      workbook.creator = "CatatUang";
      workbook.created = new Date();
      const worksheet = workbook.addWorksheet("Riwayat");
      worksheet.columns = [
        { header: "Tanggal", key: "date", width: 14 },
        { header: "Jenis", key: "type", width: 16 },
        { header: "Kategori", key: "category", width: 30 },
        { header: "Catatan", key: "note", width: 34 },
        { header: "Nominal (Rp)", key: "amount", width: 18, style: { numFmt: "#,##0" } },
        { header: "Dibuat oleh", key: "createdBy", width: 26 },
        { header: "Dibuat (WIB)", key: "createdAt", width: 24 },
        { header: "Diubah oleh", key: "updatedBy", width: 26 },
        { header: "Diubah (WIB)", key: "updatedAt", width: 24 },
      ];
      worksheet.addRows(visibleTransactions.map((transaction) => ({
        date: transaction.date,
        type: transaction.type === "income" ? "Pemasukan" : "Pengeluaran",
        category: transaction.category,
        note: transaction.note,
        amount: transaction.amount,
        createdBy: transaction.createdBy ?? "",
        createdAt: formatWib(transaction.createdAt),
        updatedBy: transaction.updatedBy ?? "",
        updatedAt: formatWib(transaction.updatedAt),
      })));
      worksheet.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } };
      worksheet.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF183A32" } };
      worksheet.autoFilter = { from: "A1", to: `I${visibleTransactions.length + 1}` };
      worksheet.views = [{ state: "frozen", ySplit: 1 }];
      const buffer = await workbook.xlsx.writeBuffer();
      const blob = new Blob([buffer], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `CatatUang-Riwayat-${month}.xlsx`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setToast("File Excel berhasil diekspor.");
    } catch (error) {
      console.error("Gagal mengekspor riwayat.", error);
      setToast("Ekspor Excel gagal. Coba lagi.");
    }
  }

  async function addCategory(event) {
    event.preventDefault();
    const name = newCategory.trim();
    if (!name) return;
    const lowered = name.toLocaleLowerCase("id-ID");
    if (parentCategory) {
      const group = categories.find((item) => item.id === parentCategory);
      if (!group || group.name.toLocaleLowerCase("id-ID") === lowered || group.items.some((item) => item.toLocaleLowerCase("id-ID") === lowered)) {
        setToast("Nama subkategori sudah ada di kelompok ini.");
        return;
      }
      await saveStore({ ...store, categories: categories.map((item) => item.id === group.id ? { ...item, items: [...item.items, name] } : item) }, "Subkategori ditambahkan.");
    } else {
      if (categories.some((item) => (item.type ?? "expense") === categoryView && item.name.toLocaleLowerCase("id-ID") === lowered)) {
        setToast("Kategori dengan nama itu sudah ada.");
        return;
      }
      await saveStore({ ...store, categories: [...categories, { id: newId(), name, items: [], type: categoryView, color: newCategoryColor }] }, "Kategori ditambahkan.");
    }
    setNewCategory("");
    setParentCategory("");
    setNewCategoryColor(categoryView === "income" ? "#3f8965" : "#c96b68");
  }

  function beginEditCategory(group) {
    setEditingCategoryId(group.id);
    setCategoryNameDraft(group.name);
    setCategoryColorDraft(categoryColor(group.name));
  }

  async function saveCategoryEdit(event, group) {
    event.preventDefault();
    const name = categoryNameDraft.trim();
    if (!name) {
      setToast("Nama kategori tidak boleh kosong.");
      return;
    }
    const duplicate = categories.some((item) => item.id !== group.id && (item.type ?? "expense") === (group.type ?? "expense") && item.name.toLocaleLowerCase("id-ID") === name.toLocaleLowerCase("id-ID"));
    if (duplicate) {
      setToast("Kategori dengan nama itu sudah ada.");
      return;
    }
    const oldPrefix = `${group.name}: `;
    const nextCategories = categories.map((item) => item.id === group.id ? { ...item, name, color: categoryColorDraft } : item);
    const nextTransactions = transactions.map((transaction) => {
      if (transaction.category === group.name) return { ...transaction, category: name };
      if (transaction.category.startsWith(oldPrefix)) return { ...transaction, category: `${name}${transaction.category.slice(group.name.length)}` };
      return transaction;
    });
    await saveStore({ ...store, categories: nextCategories, transactions: nextTransactions }, "Kategori diperbarui.");
    setEditingCategoryId(null);
  }

  async function saveSubcategoryEdit(event) {
    event.preventDefault();
    const { groupId, index, name: draft } = editingSubcategory;
    const group = categories.find((item) => item.id === groupId);
    const oldName = group?.items[index];
    const name = draft.trim();
    if (!group || !oldName || !name) return;
    if (group.items.some((item, itemIndex) => itemIndex !== index && item.toLocaleLowerCase("id-ID") === name.toLocaleLowerCase("id-ID"))) {
      setToast("Subkategori dengan nama itu sudah ada.");
      return;
    }
    const oldValue = `${group.name}: ${oldName}`;
    const newValue = `${group.name}: ${name}`;
    const nextCategories = categories.map((item) => item.id === groupId ? { ...item, items: item.items.map((value, itemIndex) => itemIndex === index ? name : value) } : item);
    const nextTransactions = transactions.map((transaction) => transaction.category === oldValue ? { ...transaction, category: newValue } : transaction);
    await saveStore({ ...store, categories: nextCategories, transactions: nextTransactions }, "Subkategori diperbarui.");
    setEditingSubcategory(null);
  }

  async function removeCategory(groupId, itemIndex = null) {
    const group = categories.find((item) => item.id === groupId);
    if (!group) return;
    if (itemIndex === null) {
      if (categories.length === 1) {
        setToast("Sisakan setidaknya satu kategori.");
        return;
      }
      if (!window.confirm(`Hapus kategori ${group.name}? Catatan lama tetap tersimpan.`)) return;
      await saveStore({ ...store, categories: categories.filter((item) => item.id !== groupId) }, "Kategori dihapus.");
      return;
    }
    const item = group.items[itemIndex];
    if (!item || !window.confirm(`Hapus subkategori ${item}? Catatan lama tetap tersimpan.`)) return;
    const items = group.items.filter((_, index) => index !== itemIndex);
    const nextGroup = items.length === 0 && group.items.length > 0 ? { ...group, items: [], name: group.name } : { ...group, items };
    await saveStore({ ...store, categories: categories.map((entry) => entry.id === groupId ? nextGroup : entry) }, "Subkategori dihapus.");
  }

  function changeMonth(offset) {
    const selected = new Date(`${month}-15T12:00:00`);
    selected.setMonth(selected.getMonth() + offset);
    setMonth(toLocalDate(selected).slice(0, 7));
  }

  if (loadError) return <div className="load-error"><House size={24} /><h1>CatatUang</h1><p>{loadError}</p></div>;
  if (!authReady) return <div className="loading"><span className="brand-mark">c.</span><p>Memeriksa sesi...</p></div>;
  if (!currentUser) return <AuthScreen hasUsers={hasUsers} busy={authBusy} error={authError} onSubmit={authenticate} />;
  if (!store) return <div className="loading"><span className="brand-mark">c.</span><p>Menyiapkan catatan keluarga...</p></div>;

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand"><div className="brand-mark">c.</div><div><div className="brand-name">CatatUang</div><div className="brand-caption">catatan keuangan keluarga</div></div></div>
        <div className="side-label">Ruang keluarga</div>
        <button className={`side-link ${view === "dashboard" ? "active" : ""}`} onClick={() => setView("dashboard")} aria-current={view === "dashboard" ? "page" : undefined}><LayoutDashboard size={17} /><span>Dashboard</span></button>
        <button className={`side-link ${view === "entry" ? "active" : ""}`} onClick={() => { resetForm(); setView("entry"); }} aria-current={view === "entry" ? "page" : undefined}><ClipboardPlus size={17} /><span>Pencatatan</span></button>
        <button className={`side-link ${view === "history" ? "active" : ""}`} onClick={() => setView("history")} aria-current={view === "history" ? "page" : undefined}><HistoryIcon size={17} /><span>Riwayat pencatatan</span></button>
        <button className={`side-link ${view === "categories" ? "active" : ""}`} onClick={() => setView("categories")} aria-current={view === "categories" ? "page" : undefined}><Settings2 size={17} /><span>Kategori</span></button>
        <button className={`side-link ${view === "backup" ? "active" : ""}`} onClick={() => setView("backup")} aria-current={view === "backup" ? "page" : undefined}><Download size={17} /><span>Backup data</span></button>
        <div className="side-spacer" />
        <div className="family-note"><House size={16} /><strong>Rapi sedikit demi sedikit.</strong><p>Catat yang masuk dan keluar. Biar rencana keluarga tetap terasa ringan.</p></div>
        <div className="account-footer"><span title={currentUser.username}>{currentUser.username}</span><button className="logout-button" onClick={logout} aria-label="Keluar"><LogOut size={15} /></button></div>
      </aside>

      <main className="main">
        <div className="mobile-brand"><div className="mobile-brand-name"><div className="brand-mark">c.</div><div className="brand-name">CatatUang</div></div><button className="logout-button" onClick={logout} aria-label={`Keluar dari ${currentUser.username}`} title={`Keluar dari ${currentUser.username}`}><LogOut size={15} /></button></div>
        <header className="topbar">
          <div><p className="eyebrow">Keuangan rumah tangga</p><h1>{view === "dashboard" ? "Dashboard" : view === "entry" ? "Pencatatan" : view === "history" ? "Riwayat pencatatan" : view === "categories" ? "Kategori" : "Backup data"}</h1></div>
          <div className="top-actions">
            <div className="top-control-group">
            <div className="month-control" aria-label="Pilih bulan">
              <button onClick={() => changeMonth(-1)} aria-label="Bulan sebelumnya"><ArrowLeft size={15} /></button>
              <label className="month-picker"><span>{new Intl.DateTimeFormat("id-ID", { month: "long", year: "numeric" }).format(new Date(`${month}-15T12:00:00`))}</span><input type="month" value={month} onChange={(event) => setMonth(event.target.value)} aria-label="Bulan yang ditampilkan" /></label>
              <button onClick={() => changeMonth(1)} aria-label="Bulan berikutnya"><ArrowRight size={15} /></button>
            </div>
            <button className="theme-toggle" onClick={() => setTheme(theme === "dark" ? "light" : "dark")} aria-label={theme === "dark" ? "Aktifkan tema terang" : "Aktifkan tema gelap"} title={theme === "dark" ? "Tema terang" : "Tema gelap"}>{theme === "dark" ? <Sun size={16} /> : <Moon size={16} />}</button>
            <button className="theme-toggle amount-toggle" onClick={() => setAmountsVisible((visible) => !visible)} aria-label={amountsVisible ? "Sembunyikan nominal" : "Tampilkan nominal"} title={amountsVisible ? "Sembunyikan nominal" : "Tampilkan nominal"}>{amountsVisible ? <EyeOff size={16} /> : <Eye size={16} />}</button>
            </div>
          </div>
        </header>

        <nav className="mobile-nav" aria-label="Menu utama">
          <button className={view === "dashboard" ? "active" : ""} onClick={() => setView("dashboard")}><LayoutDashboard size={16} /><span>Dashboard</span></button>
          <button className={view === "entry" ? "active" : ""} onClick={() => { resetForm(); setView("entry"); }}><ClipboardPlus size={16} /><span>Pencatatan</span></button>
          <button className={view === "history" ? "active" : ""} onClick={() => setView("history")}><HistoryIcon size={16} /><span>Riwayat</span></button>
            <button className={view === "categories" ? "active" : ""} onClick={() => setView("categories")}><Settings2 size={16} /><span>Kategori</span></button>
          <button className={view === "backup" ? "active" : ""} onClick={() => setView("backup")}><Download size={16} /><span>Backup</span></button>
        </nav>

        {view === "dashboard" && <>
          <section className="panel balance-chart-panel" aria-labelledby="balance-chart-title">
            <div className="panel-header"><div><h2 className="panel-title" id="balance-chart-title">Arus uang bulan ini</h2><p className="panel-kicker">Perbandingan pemasukan dan pengeluaran</p></div></div>
            <div className="balance-chart-content">
              <div className={`balance-donut${totals.income + totals.expense === 0 ? " empty" : ""}`} style={{ "--income-share": `${totals.income + totals.expense ? totals.income / (totals.income + totals.expense) * 100 : 50}%` }}><div className="donut-center"><span>Sisa</span><strong>{displayCurrency(totals.balance)}</strong></div></div>
              <div className="chart-legend"><div><span className="legend-dot income-legend" /><span>Pemasukan</span><strong>{displayCurrency(totals.income)}</strong></div><div><span className="legend-dot expense-legend" /><span>Pengeluaran</span><strong>{displayCurrency(totals.expense)}</strong></div></div>
            </div>
          </section>
          <section className="summary" aria-label="Ringkasan transaksi bulan ini">
            <article className="summary-card income"><div className="summary-label"><ArrowDownLeft size={15} /> Pemasukan</div><div className="summary-value">{displayCurrency(totals.income)}</div><div className="summary-sub">{totals.incomeCount} transaksi masuk</div></article>
            <article className="summary-card expense"><div className="summary-label"><ArrowUpRight size={15} /> Pengeluaran</div><div className="summary-value">{displayCurrency(totals.expense)}</div><div className="summary-sub">{totals.expenseCount} transaksi keluar</div></article>
            <article className="summary-card balance"><div className="summary-label"><Wallet size={15} /> Sisa bulan ini</div><div className="summary-value">{displayCurrency(totals.balance)}</div><div className="summary-sub">Pemasukan dikurangi pengeluaran</div></article>
          </section>
          <div className="dashboard-grid">
            <section className="panel breakdown-panel"><div className="panel-header"><div><h2 className="panel-title">Ke mana uang pergi?</h2><p className="panel-kicker">Pengeluaran terbesar bulan ini</p></div></div><div className="breakdown dashboard-breakdown">{breakdown.length ? breakdown.map(([name, value]) => <div className="category-bar" key={name}><div className="bar-label"><span><i className="category-dot" style={{ backgroundColor: categoryColor(name) }} />{name}</span><span>{displayCurrency(value)}</span></div><div className="bar-track"><div className="bar-fill" style={{ width: `${Math.max(4, value / breakdown[0][1] * 100)}%`, backgroundColor: categoryColor(name) }} /></div></div>) : <div className="breakdown-empty">Belum ada pengeluaran yang tercatat.</div>}</div></section>
            <section className="panel recent-panel"><div className="panel-header"><div><h2 className="panel-title">Transaksi terbaru</h2><p className="panel-kicker">{monthTransactions.length} catatan bulan ini</p></div><button className="text-button" onClick={() => setView("history")}>Lihat semua <ArrowRight size={14} /></button></div><div className="transaction-list">{[...monthTransactions].sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id)).slice(0, 5).map((transaction) => <article className="transaction-row" key={transaction.id}><div className="transaction-main"><div className={`transaction-mark ${transaction.type}`} style={{ "--category-color": categoryColor(transaction.category) }}>{transaction.type === "income" ? <ArrowDownLeft size={17} /> : <ArrowUpRight size={17} />}</div><div className="transaction-description"><div className="transaction-name">{transaction.note || transaction.category}</div><div className="transaction-meta">{transaction.category} <span>·</span> {new Intl.DateTimeFormat("id-ID", { day: "numeric", month: "short" }).format(new Date(`${transaction.date}T12:00:00`))}</div></div></div><div className={`transaction-amount ${transaction.type}`}>{transaction.type === "income" ? "+" : "−"}{displayCurrency(transaction.amount)}</div></article>)}{monthTransactions.length === 0 && <div className="empty-state"><strong>Belum ada catatan bulan ini</strong><p>Catat transaksi pertama keluarga.</p><button className="add-button" onClick={() => setView("entry")}><Plus size={14} /> Catat transaksi</button></div>}</div></section>
          </div>
        </>}

        {view === "entry" && <section className={`panel entry-panel ${type}`} id="entry-panel" aria-labelledby="entry-heading">
          <div className="panel-header"><div><h2 className="panel-title" id="entry-heading">{editingId ? "Ubah transaksi" : "Catat transaksi"}</h2><p className="panel-kicker">Satu catatan kecil, gambaran lebih jelas.</p></div><CircleHelp size={17} className="help-icon" aria-label="Data disimpan di server lokal" /></div>
          <form className="entry-form" onSubmit={submitTransaction}>
            <div className="type-switch" role="group" aria-label="Jenis transaksi"><button type="button" className={type === "expense" ? "selected expense" : ""} onClick={() => { setType("expense"); setCategory(""); }}>Pengeluaran</button><button type="button" className={type === "income" ? "selected income" : ""} onClick={() => { setType("income"); setCategory(""); }}>Pemasukan</button></div>
            <div className="field"><label htmlFor="amount">Jumlah</label><div className="amount-field"><span>Rp</span><input id="amount" type="text" inputMode="numeric" autoComplete="off" value={formatAmountInput(amount)} onChange={(event) => setAmount(event.target.value.replace(/\D/g, ""))} placeholder="0" required /></div></div>
            <div className="field"><label htmlFor="category">Kategori</label><label className="select-wrap category-select-wrap"><select id="category" value={category} onChange={(event) => setCategory(event.target.value)} required><option value="" disabled>Pilih kategori</option>{categories.filter((group) => (group.type ?? "expense") === type).map((group) => <optgroup label={group.name} key={group.id}><option value={group.name}>{group.name}</option>{group.items.map((item) => <option value={`${group.name}: ${item}`} key={item}>{item}</option>)}</optgroup>)}</select><ChevronDown size={15} /></label></div>
            <div className="field"><label htmlFor="date">Tanggal</label><input id="date" type="date" value={date} onChange={(event) => setDate(event.target.value)} required /></div>
            <div className="field"><label htmlFor="note">Catatan <span>(opsional)</span></label><input id="note" type="text" maxLength={80} value={note} onChange={(event) => setNote(event.target.value)} placeholder="Contoh: belanja mingguan" /></div>
            <div className="form-actions"><button className="save-button" type="submit"><Check size={15} /> {editingId ? "Simpan perubahan" : "Simpan transaksi"}</button>{editingId && <button className="cancel-button" type="button" onClick={resetForm}>Batal</button>}</div>
          </form>
        </section>}

        {view === "history" && <section className="panel transaction-panel history-panel" aria-labelledby="transactions-heading">
          <div className="panel-header"><div><h2 className="panel-title" id="transactions-heading">Riwayat pencatatan</h2><p className="panel-kicker">{visibleTransactions.length} catatan {monthTransactions.length ? `· ${new Intl.DateTimeFormat("id-ID", { month: "long", year: "numeric" }).format(new Date(`${month}-15T12:00:00`))}` : "bulan ini"}</p></div><div className="history-actions"><button className="export-button" onClick={exportHistory} disabled={!visibleTransactions.length}><FileSpreadsheet size={15} /> Export Excel</button></div></div>
          <div className="filters"><label className="search-box"><Search size={15} /><input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Cari catatan..." aria-label="Cari transaksi" /></label><label className="select-wrap"><select value={typeFilter} onChange={(event) => setTypeFilter(event.target.value)} aria-label="Filter jenis transaksi"><option value="all">Semua jenis</option><option value="expense">Pengeluaran</option><option value="income">Pemasukan</option></select><ChevronDown size={14} /></label></div>
          <div className="transaction-list" aria-live="polite">{visibleTransactions.length ? visibleTransactions.map((transaction) => <article className="transaction-row" key={transaction.id}><div className="transaction-main"><div className={`transaction-mark ${transaction.type}`} style={{ "--category-color": categoryColor(transaction.category) }}>{transaction.type === "income" ? <ArrowDownLeft size={17} /> : <ArrowUpRight size={17} />}</div><div className="transaction-description"><div className="transaction-name">{transaction.note || transaction.category}</div><div className="transaction-meta">{transaction.category} <span>·</span> {new Intl.DateTimeFormat("id-ID", { day: "numeric", month: "short", year: "numeric" }).format(new Date(`${transaction.date}T12:00:00`))}</div>{(transaction.createdBy || transaction.updatedBy) && <div className="transaction-audit">{transaction.createdBy && <span>Dibuat {transaction.createdBy} · {formatWib(transaction.createdAt)}</span>}{transaction.updatedBy && <span>Diubah {transaction.updatedBy} · {formatWib(transaction.updatedAt)}</span>}</div>}</div></div><div className="transaction-side"><div className={`transaction-amount ${transaction.type}`}>{transaction.type === "income" ? "+" : "−"}{displayCurrency(transaction.amount)}</div><div className="row-actions"><button onClick={() => editTransaction(transaction)} aria-label="Ubah transaksi"><Pencil size={13} /><span>Ubah</span></button><button onClick={() => openTransactionLog(transaction)} aria-label="Lihat log transaksi"><HistoryIcon size={13} /><span>Log</span></button><button onClick={() => deleteTransaction(transaction)} aria-label="Hapus transaksi"><Trash2 size={13} /><span>Hapus</span></button></div></div></article>) : <div className="empty-state"><div className="empty-symbol">{query || typeFilter !== "all" ? <Search size={18} /> : <Wallet size={18} />}</div><strong>{query || typeFilter !== "all" ? "Catatan tidak ditemukan" : "Belum ada catatan bulan ini"}</strong><p>{query || typeFilter !== "all" ? "Coba kata kunci atau filter lain." : "Mulai catat pemasukan atau pengeluaran keluarga."}</p></div>}</div>
        </section>}

        {view === "backup" && <section className="panel backup-panel" aria-labelledby="backup-heading">
          <div className="panel-header"><div><h2 className="panel-title" id="backup-heading">Cadangan data</h2><p className="panel-kicker">Simpan salinan kategori dan transaksi keluarga.</p></div></div>
          <div className="backup-content">
            <section className="backup-option"><div className="backup-icon"><House size={19} /></div><div className="backup-copy"><h3>{familyInfo?.name || "Grup keluarga"}</h3><p>{familyInfo?.memberCount ?? 1} anggota berbagi kategori dan transaksi yang sama.</p><code className="invite-code">{familyInfo?.inviteCode || "Memuat kode..."}</code></div><button className="export-button" onClick={copyInviteCode} disabled={!familyInfo?.inviteCode}><Copy size={15} /> Salin kode</button></section>
            <section className="backup-option"><div className="backup-icon"><Download size={19} /></div><div className="backup-copy"><h3>Unduh cadangan</h3><p>File JSON berisi {categories.length} kategori dan {transactions.length} transaksi.</p></div><button className="add-button" onClick={exportBackup}><Download size={15} /> Unduh file</button></section>
            <section className="backup-option"><div className="backup-icon"><Upload size={19} /></div><div className="backup-copy"><h3>Pulihkan cadangan</h3><p>Pilih file cadangan CatatUang berformat JSON.</p></div><button className="export-button" onClick={() => backupInputRef.current?.click()} disabled={backupBusy}><Upload size={15} /> {backupBusy ? "Memulihkan..." : "Pilih file"}</button><input ref={backupInputRef} className="visually-hidden" type="file" accept=".json,application/json" onChange={restoreBackup} aria-label="Pilih file cadangan" /></section>
            <p className="backup-warning">Pemulihan akan mengganti seluruh data saat ini. Unduh cadangan terbaru sebelum melanjutkan.</p>
          </div>
        </section>}

        {view === "categories" && <section className="panel category-manager-panel" aria-labelledby="category-manager-heading">
          <div className="panel-header"><div><h2 className="panel-title" id="category-manager-heading">Kategori keluarga</h2><p className="panel-kicker">Ubah nama, warna, dan subkategori sesuai kebutuhan.</p></div></div>
          <div className="type-switch category-switch" role="group" aria-label="Jenis kategori"><button className={categoryView === "expense" ? "selected expense" : ""} onClick={() => { setCategoryView("expense"); setParentCategory(""); setNewCategoryColor("#c96b68"); setEditingCategoryId(null); setEditingSubcategory(null); }}>Pengeluaran</button><button className={categoryView === "income" ? "selected income" : ""} onClick={() => { setCategoryView("income"); setParentCategory(""); setNewCategoryColor("#3f8965"); setEditingCategoryId(null); setEditingSubcategory(null); }}>Pemasukan</button></div>
          <form className="category-add" onSubmit={addCategory}><input value={newCategory} onChange={(event) => setNewCategory(event.target.value)} maxLength={40} placeholder="Nama kategori atau subkategori" aria-label="Nama kategori baru" required /><label className="category-color-control" title="Warna kategori"><input type="color" value={newCategoryColor} onChange={(event) => setNewCategoryColor(event.target.value)} aria-label="Pilih warna kategori" /></label><label className="select-wrap"><select value={parentCategory} onChange={(event) => setParentCategory(event.target.value)} aria-label="Jenis kategori"><option value="">Kategori utama</option>{categoryGroups.map((group) => <option value={group.id} key={group.id}>Subkategori · {group.name}</option>)}</select><ChevronDown size={14} /></label><button type="submit"><Plus size={14} /> Tambah</button></form>
          <div className="category-list">{categoryGroups.map((group) => <section className="category-group" key={group.id}>
            {editingCategoryId === group.id ? <form className="category-edit-form" onSubmit={(event) => saveCategoryEdit(event, group)}><input value={categoryNameDraft} onChange={(event) => setCategoryNameDraft(event.target.value)} maxLength={40} aria-label={`Nama kategori ${group.name}`} required /><label className="category-color-control" title="Warna kategori"><input type="color" value={categoryColorDraft} onChange={(event) => setCategoryColorDraft(event.target.value)} aria-label={`Warna kategori ${group.name}`} /></label><button className="small-action save-category" type="submit"><Check size={14} /> Simpan</button><button className="small-action" type="button" onClick={() => setEditingCategoryId(null)}>Batal</button></form> : <div className="category-group-head"><span><i className="category-dot" style={{ backgroundColor: categoryColor(group.name) }} />{group.name}</span><div className="category-actions"><button onClick={() => beginEditCategory(group)}><Pencil size={13} /> Ubah</button><button onClick={() => removeCategory(group.id)}><Trash2 size={13} /> Hapus</button></div></div>}
            <div className="category-items">{group.items.map((item, index) => editingSubcategory?.groupId === group.id && editingSubcategory.index === index ? <form className="subcategory-edit-form" key={`${item}-${index}`} onSubmit={saveSubcategoryEdit}><input value={editingSubcategory.name} onChange={(event) => setEditingSubcategory({ ...editingSubcategory, name: event.target.value })} maxLength={40} aria-label={`Nama subkategori ${item}`} required /><button className="small-action save-category" type="submit" aria-label="Simpan subkategori"><Check size={13} /></button><button className="small-action" type="button" onClick={() => setEditingSubcategory(null)} aria-label="Batal mengubah subkategori"><X size={13} /></button></form> : <span className="category-chip" key={`${item}-${index}`}>{item}<button type="button" onClick={() => setEditingSubcategory({ groupId: group.id, index, name: item })} aria-label={`Ubah ${item}`}><Pencil size={12} /></button><button type="button" onClick={() => removeCategory(group.id, index)} aria-label={`Hapus ${item}`}><X size={13} /></button></span>)}</div>
          </section>)}</div>
        </section>}
      </main>
      {logTarget && <div className="modal-backdrop" onClick={() => setLogTarget(null)}><section className="category-dialog log-dialog" role="dialog" aria-modal="true" aria-labelledby="log-title" onClick={(event) => event.stopPropagation()}><div className="dialog-head"><div><h2 id="log-title">Log transaksi</h2><p>{logTarget.note || logTarget.category} · waktu dalam WIB</p></div><button className="icon-button" onClick={() => setLogTarget(null)} aria-label="Tutup log"><X size={16} /></button></div><div className="log-list">{logEntries === null ? <p className="log-empty">Memuat log...</p> : logEntries.length === 0 ? <p className="log-empty">Belum ada log. Transaksi ini dibuat sebelum pencatatan log aktif.</p> : logEntries.map((entry) => <article className="log-entry" key={entry.id}><div className="log-entry-head"><strong>{entry.action === "create" ? "Dibuat" : entry.action === "update" ? "Diubah" : "Dihapus"}</strong><span>{formatWib(entry.at)}</span></div><div className="log-entry-by">oleh {entry.by ?? "akun yang sudah dihapus"}</div>{describeLogChange(entry).map((line) => <div className="log-entry-change" key={line}>{line}</div>)}</article>)}</div></section></div>}
      {toast && <div className="toast" role="status" aria-live="polite">{toast}</div>}
    </div>
  );
}

export default App;

function AuthScreen({ hasUsers, busy, error, onSubmit }) {
  const [mode, setMode] = useState(hasUsers ? "login" : "create");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [familyName, setFamilyName] = useState("");
  const [familyCode, setFamilyCode] = useState("");

  function submit(event) {
    event.preventDefault();
    onSubmit({ username: username.trim().toLowerCase(), password, mode, familyName: familyName.trim(), familyCode: familyCode.trim() });
  }

  return (
    <main className="auth-page">
      <section className="auth-panel" aria-labelledby="auth-title">
        <div className="auth-brand"><span className="brand-mark">c.</span><span>CatatUang</span></div>
        <p className="eyebrow">Catatan keuangan keluarga</p>
        <h1 id="auth-title">{mode === "login" ? "Masuk ke akun" : mode === "join" ? "Gabung keluarga" : "Buat akun keluarga"}</h1>
        <p className="auth-description">{mode === "login" ? "Masuk untuk melihat catatan keluarga." : mode === "join" ? "Masukkan kode undangan agar akun Anda melihat data keluarga yang sama." : "Buat akun dan grup keluarga baru untuk mulai mencatat."}</p>
        {hasUsers && <div className="type-switch auth-modes" role="group" aria-label="Pilihan akun"><button type="button" className={mode === "login" ? "selected" : ""} onClick={() => setMode("login")}>Masuk</button><button type="button" className={mode === "join" ? "selected" : ""} onClick={() => setMode("join")}>Gabung</button><button type="button" className={mode === "create" ? "selected" : ""} onClick={() => setMode("create")}>Buat keluarga</button></div>}
        <form className="auth-form" onSubmit={submit}>
          {mode === "create" && <div className="field"><label htmlFor="auth-family-name">Nama keluarga</label><input id="auth-family-name" type="text" value={familyName} onChange={(event) => setFamilyName(event.target.value)} maxLength={80} placeholder="Contoh: Keluarga Putri" required /></div>}
          {mode === "join" && <div className="field"><label htmlFor="auth-family-code">Kode undangan</label><input id="auth-family-code" type="text" value={familyCode} onChange={(event) => setFamilyCode(event.target.value.toUpperCase())} maxLength={32} autoComplete="off" placeholder="XXXX-XXXX-XXXX-XXXX" required /></div>}
          <div className="field"><label htmlFor="auth-username">Username</label>{mode === "login" ? <input id="auth-username" type="text" value={username} onChange={(event) => setUsername(event.target.value)} autoComplete="username" autoCapitalize="none" spellCheck={false} maxLength={254} required /> : <input id="auth-username" type="text" value={username} onChange={(event) => setUsername(event.target.value.toLowerCase())} autoComplete="username" autoCapitalize="none" spellCheck={false} minLength={3} maxLength={32} pattern="[a-z0-9._\-]{3,32}" title="3–32 karakter: huruf kecil, angka, titik, garis bawah, atau strip" placeholder="contoh: rahmi" required />}{mode !== "login" && <span className="auth-hint">3–32 karakter: huruf kecil, angka, titik (.), garis bawah (_), atau strip (-).</span>}</div>
          <div className="field"><label htmlFor="auth-password">Kata sandi</label><input id="auth-password" type="password" value={password} onChange={(event) => setPassword(event.target.value)} autoComplete={mode === "login" ? "current-password" : "new-password"} minLength={mode === "login" ? 1 : 10} maxLength={128} required /><span className="auth-hint">{mode === "login" ? "Gunakan kata sandi akun Anda." : "Gunakan minimal 10 karakter."}</span></div>
          {error && <p className="auth-error" role="alert">{error}</p>}
          <button className="save-button auth-submit" type="submit" disabled={busy}>{busy ? "Memproses..." : mode === "login" ? "Masuk" : mode === "join" ? "Gabung keluarga" : "Buat keluarga"}</button>
        </form>
        <p className="auth-security">Kata sandi disimpan dalam bentuk hash. Data transaksi hanya tersedia setelah masuk.</p>
      </section>
    </main>
  );
}