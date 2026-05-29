import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  LayoutDashboard, FileText, Users, Settings, Bell, Search, Plus, AlertTriangle, 
  CheckCircle2, Clock, Upload, Download, Calculator, LogOut, Lock, User, 
  BookOpen, FileArchive, Receipt, Building2, Eye, EyeOff, Loader2, Moon, Sun, Edit, Save, X, Calendar,
  UploadCloud, Check, UserPlus, Trash2, Wand2, RefreshCw, Layers
} from 'lucide-react';

// --- FIREBASE IMPORTS ---
import { initializeApp } from 'firebase/app';
import { getAuth, signInAnonymously, signInWithCustomToken, onAuthStateChanged } from 'firebase/auth';
import { getFirestore, collection, getDocs, addDoc, updateDoc, setDoc, doc, deleteDoc } from 'firebase/firestore';

// --- FIREBASE SETUP ---
const firebaseConfig = typeof __firebase_config !== 'undefined' ? JSON.parse(__firebase_config) : {};
const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);

const appId = typeof __app_id !== 'undefined' ? __app_id : 'default-app-id';

// ==========================================
// SISTEM KEAMANAN (ENKRIPSI & HASHING)
// ==========================================
const SECRET_PASSPHRASE = "RSUD_LEBONG_SECURE_KEY_2026"; 

const hashPassword = async (password) => {
  const encoder = new TextEncoder();
  const data = encoder.encode(password);
  const hashBuffer = await crypto.subtle.digest('SHA-256', data);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  return hashArray.map(b => b.toString(16).padStart(2, '0')).join('');
};

const getCryptoKey = async () => {
  const enc = new TextEncoder();
  const keyMaterial = await crypto.subtle.importKey(
    "raw", enc.encode(SECRET_PASSPHRASE.padEnd(32, '0').slice(0, 32)),
    { name: "AES-GCM" }, false, ["encrypt", "decrypt"]
  );
  return keyMaterial;
};

const bufferToBase64 = (buffer) => {
  let binary = '';
  const bytes = new Uint8Array(buffer);
  const len = bytes.byteLength;
  const chunkSize = 8192;
  for (let i = 0; i < len; i += chunkSize) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
};

const base64ToBuffer = (base64) => {
  const binary_string = atob(base64);
  const len = binary_string.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary_string.charCodeAt(i);
  }
  return bytes;
};

const encryptPayload = async (dataObj) => {
  const key = await getCryptoKey();
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const enc = new TextEncoder();
  const ciphertext = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv: iv }, key, enc.encode(JSON.stringify(dataObj))
  );
  return {
    isEncrypted: true,
    iv: Array.from(iv).map(b => b.toString(16).padStart(2, '0')).join(''),
    payload: bufferToBase64(ciphertext)
  };
};

const decryptPayload = async (encryptedDoc) => {
  if (!encryptedDoc.isEncrypted) return encryptedDoc;
  try {
    const key = await getCryptoKey();
    const iv = new Uint8Array(encryptedDoc.iv.match(/.{1,2}/g).map(byte => parseInt(byte, 16)));
    const ciphertext = base64ToBuffer(encryptedDoc.payload);
    const decrypted = await crypto.subtle.decrypt({ name: "AES-GCM", iv: iv }, key, ciphertext);
    const dec = new TextDecoder();
    return JSON.parse(dec.decode(decrypted));
  } catch (e) {
    console.error("Gagal mendekripsi data.", e);
    return null;
  }
};

// ==========================================
// UTILITAS: KOMPRESI GAMBAR
// ==========================================
const compressImage = (base64Str, maxWidth = 1000, maxHeight = 1000) => {
  return new Promise((resolve) => {
    if (!base64Str.startsWith('data:image')) return resolve(base64Str);
    let img = new Image();
    img.src = base64Str;
    img.onload = () => {
      let canvas = document.createElement('canvas');
      let width = img.width;
      let height = img.height;

      if (width > height) {
        if (width > maxWidth) {
          height = Math.round((height *= maxWidth / width));
          width = maxWidth;
        }
      } else {
        if (height > maxHeight) {
          width = Math.round((width *= maxHeight / height));
          height = maxHeight;
        }
      }
      canvas.width = width;
      canvas.height = height;
      let ctx = canvas.getContext('2d');
      ctx.drawImage(img, 0, 0, width, height);
      resolve(canvas.toDataURL('image/jpeg', 0.6)); 
    };
    img.onerror = () => resolve(base64Str);
  });
};

const initialUsers = [
  { name: 'Budi Santoso', username: 'staf', password: 'a665a45920422f9d417e4867efdc4fb8a04a1f3fff1fa07e998e86f7f7a27ae3', role: 'staf' },
  { name: 'Siti Aminah, S.E.', username: 'bendahara', password: 'a665a45920422f9d417e4867efdc4fb8a04a1f3fff1fa07e998e86f7f7a27ae3', role: 'bendahara' },
  { name: 'Administrator', username: 'admin', password: '240be518fabd2724ddb6f04eeb1da5967448d7e831c08c8fa822809f74c720a9', role: 'admin' },
];

export default function App() {
  const [activeMenu, setActiveMenu] = useState('dashboard');
  const [transactions, setTransactions] = useState([]);
  const [users, setUsers] = useState([]);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [fbUser, setFbUser] = useState(null);
  const [toast, setToast] = useState({ show: false, message: '', type: 'info' });
  const [filterBulan, setFilterBulan] = useState('');
  const [isDarkMode, setIsDarkMode] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);

  const [appAuth, setAppAuth] = useState(() => {
    const savedSession = localStorage.getItem('ekapal_session');
    return savedSession ? JSON.parse(savedSession) : { isAuthenticated: false, role: '', name: '', username: '' };
  });
  
  const [loginForm, setLoginForm] = useState({ 
    username: localStorage.getItem('ekapal_saved_username') || '', 
    password: '', rememberMe: !!localStorage.getItem('ekapal_saved_username') 
  });
  const [showPassword, setShowPassword] = useState(false);
  const [loginError, setLoginError] = useState('');

  const [isExtracting, setIsExtracting] = useState(false); 
  const [isExtractingNtpn, setIsExtractingNtpn] = useState(false); 
  const [batchProgress, setBatchProgress] = useState({ isRunning: false, current: 0, total: 0, type: '' });
  
  // States for Modals
  const [isUserModalOpen, setIsUserModalOpen] = useState(false);
  const [userFormData, setUserFormData] = useState({ id: null, name: '', username: '', password: '', role: 'staf' });
  const [ntpnModal, setNtpnModal] = useState({ isOpen: false, txId: null, ntpnInput: '' });
  const [confirmDelete, setConfirmDelete] = useState({ isOpen: false, txId: null });
  const [confirmDeleteUser, setConfirmDeleteUser] = useState({ isOpen: false, userId: null });
  const [confirmDuplicate, setConfirmDuplicate] = useState({ isOpen: false });
  const [isLogoutModalOpen, setIsLogoutModalOpen] = useState(false);

  // States for Admin Bulk Delete
  const [selectedTxIds, setSelectedTxIds] = useState([]);
  const [isBulkDeleteModalOpen, setIsBulkDeleteModalOpen] = useState(false);
  const [bulkDeleteMode, setBulkDeleteMode] = useState(''); // 'selected' or 'month'
  const [monthToDelete, setMonthToDelete] = useState('');

  const [showNotifications, setShowNotifications] = useState(false);
  const notifRef = useRef(null);

  const [formData, setFormData] = useState({
    id: null, tanggal: '', vendor: '', npwp: '', bruto: '', isTermasukPPN: false, jenis: 'PPN', 
    metodeBayar: 'LS/Transfer', nilaiPajak: 0, kodeBilling: '', ntpn: '', arsipName: '', arsipUrl: '', uraian: '', lapor: false
  });

  useEffect(() => {
    const initAuth = async () => {
      try {
        if (typeof __initial_auth_token !== 'undefined' && __initial_auth_token) {
          await signInWithCustomToken(auth, __initial_auth_token);
        } else {
          await signInAnonymously(auth);
        }
      } catch (error) { console.error("Auth error:", error); }
    };
    initAuth();
    const unsubscribe = onAuthStateChanged(auth, (user) => setFbUser(user));
    return () => unsubscribe();
  }, []);

  useEffect(() => {
    const handleClickOutside = (event) => {
      if (notifRef.current && !notifRef.current.contains(event.target)) {
        setShowNotifications(false);
      }
    };
    if (showNotifications) document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [showNotifications]);

  const showToast = (message, type = 'info') => {
    setToast({ show: true, message, type });
    setTimeout(() => setToast({ show: false, message: '', type: 'info' }), 3000);
  };

  const fetchAllData = async (showNotification = false) => {
    if (!fbUser) return;
    setIsRefreshing(true);
    try {
      const txSnapshot = await getDocs(collection(db, 'artifacts', appId, 'public', 'data', 'ekapal_transactions'));
      const rawDocs = txSnapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
      const decryptedPromises = rawDocs.map(async (docData) => {
        if (docData.isEncrypted) {
          const dec = await decryptPayload(docData);
          return dec ? { id: docData.id, ...dec } : null; 
        }
        return docData; 
      });
      let data = (await Promise.all(decryptedPromises)).filter(Boolean);
      data.sort((a, b) => new Date(a.tanggal) - new Date(b.tanggal));
      setTransactions(data);

      const usersSnapshot = await getDocs(collection(db, 'artifacts', appId, 'public', 'data', 'ekapal_users'));
      if (usersSnapshot.empty) { 
        const newUsers = [];
        for (const u of initialUsers) {
          const docRef = await addDoc(collection(db, 'artifacts', appId, 'public', 'data', 'ekapal_users'), u);
          newUsers.push({ id: docRef.id, ...u });
        }
        setUsers(newUsers);
      } else { 
        setUsers(usersSnapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }))); 
      }
      if (showNotification) showToast("Data berhasil disinkronisasi.", "success");
    } catch (error) { 
      showToast("Gagal memuat data dari server.", "error"); 
    } finally {
      setIsRefreshing(false);
    }
  };

  useEffect(() => {
    if (fbUser) fetchAllData();
  }, [fbUser]);

  const hitungPajak = (inputAngka, jenisPajak, isTermasukPPN) => {
    const nilai = parseFloat(inputAngka) || 0;
    let dpp = nilai;
    if (isTermasukPPN) dpp = (nilai * 100) / 111;

    let hasilPajak = 0;
    switch (jenisPajak) {
      case 'PPN': hasilPajak = isTermasukPPN ? (nilai - dpp) : (dpp * 0.11); break;
      case 'PPh 21': hasilPajak = dpp * 0.05; break;
      case 'PPh 22': hasilPajak = dpp * 0.015; break;
      case 'PPh 23': case 'PPh Final': hasilPajak = dpp * 0.02; break; 
      default: hasilPajak = 0;
    }
    return Math.round(hasilPajak);
  };

  const hitungBrutoDariPajak = (nilaiPajak, jenis) => {
    const pajak = parseFloat(nilaiPajak) || 0;
    switch (jenis) {
      case 'PPN': return Math.round(pajak / 0.11);
      case 'PPh 21': return Math.round(pajak / 0.05);
      case 'PPh 22': return Math.round(pajak / 0.015);
      case 'PPh 23': case 'PPh Final': return Math.round(pajak / 0.02);
      default: return 0;
    }
  };

  const handleFormChange = (e) => {
    const { name, value, type, checked } = e.target;
    const val = type === 'checkbox' ? checked : value;
    let newFormData = { ...formData, [name]: val };

    if (name === 'bruto' || name === 'jenis' || name === 'isTermasukPPN') {
      newFormData.nilaiPajak = hitungPajak(
        name === 'bruto' ? val : formData.bruto,
        name === 'jenis' ? val : formData.jenis,
        name === 'isTermasukPPN' ? val : formData.isTermasukPPN
      );
    } else if (name === 'nilaiPajak') {
      newFormData.nilaiPajak = value ? parseInt(value, 10) : '';
    }
    setFormData(newFormData);
  };

  const handleOpenInputModal = () => {
    setFormData({ 
      id: null, tanggal: '', vendor: '', npwp: '', bruto: '', isTermasukPPN: false, jenis: 'PPN', 
      metodeBayar: 'LS/Transfer', nilaiPajak: '', kodeBilling: '', ntpn: '', arsipName: '', arsipUrl: '', uraian: '', lapor: false 
    });
    setIsModalOpen(true);
  };

  const handleEditTx = (tx) => {
    setFormData({ ...tx });
    setIsModalOpen(true);
  };

  const handleEditUser = (user) => {
    setUserFormData({
      id: user.id,
      name: user.name,
      username: user.username,
      password: '', // Leave empty to prevent overwriting unless typed
      role: user.role
    });
    setIsUserModalOpen(true);
  };

  const executeDeleteTx = async () => {
    if (!fbUser || !confirmDelete.txId) return;
    try {
      await deleteDoc(doc(db, 'artifacts', appId, 'public', 'data', 'ekapal_transactions', confirmDelete.txId));
      setTransactions(prev => prev.filter(t => t.id !== confirmDelete.txId));
      showToast("Data transaksi berhasil dihapus.", "success");
      setConfirmDelete({ isOpen: false, txId: null });
      setSelectedTxIds(prev => prev.filter(id => id !== confirmDelete.txId)); 
    } catch (error) { showToast("Gagal menghapus data.", "error"); }
  };

  // --- FITUR ADMIN: HAPUS MASSAL ---
  const handleSelectTx = (id) => {
    setSelectedTxIds(prev => prev.includes(id) ? prev.filter(item => item !== id) : [...prev, id]);
  };

  const handleSelectAllTx = () => {
    if (selectedTxIds.length === filteredTransactions.length) {
      setSelectedTxIds([]);
    } else {
      setSelectedTxIds(filteredTransactions.map(t => t.id));
    }
  };

  const executeBulkDelete = async () => {
    if (!fbUser) return;
    setIsLoading(true);
    try {
      let idsToDelete = [];
      if (bulkDeleteMode === 'selected') {
        idsToDelete = selectedTxIds;
      } else if (bulkDeleteMode === 'month' && monthToDelete) {
        idsToDelete = transactions.filter(t => t.tanggal.startsWith(monthToDelete)).map(t => t.id);
      } else if (bulkDeleteMode === 'month' && !monthToDelete) {
        showToast("Silakan pilih bulan yang akan dihapus.", "error");
        setIsLoading(false);
        return;
      }

      if (idsToDelete.length === 0) {
        showToast("Tidak ada data yang dapat dihapus.", "info");
        setIsBulkDeleteModalOpen(false);
        setIsLoading(false);
        return;
      }

      const deletePromises = idsToDelete.map(id => 
        deleteDoc(doc(db, 'artifacts', appId, 'public', 'data', 'ekapal_transactions', id))
      );
      
      await Promise.all(deletePromises);
      setTransactions(prev => prev.filter(t => !idsToDelete.includes(t.id)));
      
      showToast(`Berhasil menghapus ${idsToDelete.length} data.`, "success");
      setSelectedTxIds([]);
      setIsBulkDeleteModalOpen(false);
    } catch (error) {
      showToast("Gagal menghapus data secara massal.", "error");
    } finally {
      setIsLoading(false);
    }
  };

  const handleFileChange = (e) => {
    const file = e.target.files[0];
    if (file) {
      if (file.size > 10485760) {
        showToast("Ukuran file maksimal 10MB untuk sistem ini.", "error");
        e.target.value = null; return;
      }
      const reader = new FileReader();
      reader.onload = async (event) => { 
        let base64Data = event.target.result;
        if (file.type.startsWith('image/')) base64Data = await compressImage(base64Data);
        setFormData({ ...formData, arsipUrl: base64Data, arsipName: file.name }); 
      };
      reader.readAsDataURL(file);
    }
  };

  const handleAutoFill = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    if (file.size > 10485760) { showToast("Ukuran file maksimal 10MB.", "error"); e.target.value = null; return; }

    setIsExtracting(true); showToast("Sistem sedang memindai dokumen...", "info");

    try {
      const reader = new FileReader();
      reader.readAsDataURL(file);
      reader.onload = async () => {
        try {
          let base64Data = reader.result;
          const finalMimeType = file.type.startsWith('image/') ? 'image/jpeg' : file.type;
          if (file.type.startsWith('image/')) base64Data = await compressImage(base64Data);

          const apiKey = ""; 
          const promptText = `Ekstrak data dari dokumen tagihan/pajak/kwitansi ini ke format JSON. ATURAN PENTING: 1. Untuk 'nilaiPajak', cari nominal JUMLAH SETOR. JIKA ADA dua angka nol di belakang koma (misal ,00 atau .00) ABAIKAN dua angka nol tersebut. 2. WAJIB sinkronkan angka nominal dengan kalimat/huruf "Terbilang" pada kuitansi agar valid. Jika beda, ikuti yang terbilang. 3. Hilangkan semua titik/koma pada output 'nilaiPajak' (jadikan angka bulat). 4. 'tanggal' format YYYY-MM-DD. 5. 'jenis' pilih HANYA SATU: PPN, PPh 21, PPh 22, PPh 23, PPh Final.`;

          const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-preview-09-2025:generateContent?key=${apiKey}`, {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              contents: [{ parts: [{ text: promptText }, { inlineData: { mimeType: finalMimeType, data: base64Data.split(',')[1] } }] }],
              generationConfig: { 
                responseMimeType: "application/json",
                responseSchema: { type: "OBJECT", properties: { tanggal: { type: "STRING" }, vendor: { type: "STRING" }, npwp: { type: "STRING" }, nilaiPajak: { type: "STRING" }, jenis: { type: "STRING" }, kodeBilling: { type: "STRING" }, ntpn: { type: "STRING" }, uraian: { type: "STRING" } } }
              }
            })
          });

          const result = await response.json();
          const textResult = result.candidates?.[0]?.content?.parts?.[0]?.text;
          
          if (textResult) {
            let cleanJson = textResult.replace(/```json/g, '').replace(/```/g, '').trim();
            const data = JSON.parse(cleanJson);
            
            const rawPajak = data.nilaiPajak ? String(data.nilaiPajak).replace(/[^0-9]/g, '') : '';
            const pajakVal = rawPajak ? parseInt(rawPajak, 10) : 0;
            const jenisVal = data.jenis && ["PPN", "PPh 21", "PPh 22", "PPh 23", "PPh Final"].includes(data.jenis) ? data.jenis : formData.jenis;
            const brutoVal = hitungBrutoDariPajak(pajakVal, jenisVal);

            setFormData(prev => ({
              ...prev, tanggal: data.tanggal || prev.tanggal, vendor: data.vendor || prev.vendor, npwp: data.npwp || prev.npwp,
              bruto: brutoVal || prev.bruto, isTermasukPPN: false, 
              jenis: jenisVal, kodeBilling: data.kodeBilling || prev.kodeBilling, ntpn: data.ntpn || prev.ntpn, uraian: data.uraian || prev.uraian, nilaiPajak: pajakVal || prev.nilaiPajak,
              arsipName: file.name, arsipUrl: base64Data 
            }));
            showToast("Sukses! Cek dan lengkapi data yang kurang.", "success");
          }
        } catch (apiError) { console.error(apiError); showToast("Gagal mengekstrak data. Silakan isi manual.", "error"); } 
        finally { setIsExtracting(false); }
      };
    } catch (err) { setIsExtracting(false); }
    e.target.value = null; 
  };

  const handleBatchAutoFill = async (e) => {
    const files = Array.from(e.target.files);
    if (files.length === 0) return;
    
    setBatchProgress({ isRunning: true, current: 0, total: files.length, type: 'Input Massal' });
    let successCount = 0, skippedCount = 0;
    const addedInThisBatch = []; 

    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      setBatchProgress(prev => ({ ...prev, current: i + 1 }));
      if (file.size > 10485760) continue;

      try {
        const base64DataRaw = await new Promise((resolve) => {
          const reader = new FileReader();
          reader.onload = (ev) => resolve(ev.target.result);
          reader.readAsDataURL(file);
        });
        
        let base64Data = base64DataRaw;
        const finalMimeType = file.type.startsWith('image/') ? 'image/jpeg' : file.type;
        if (file.type.startsWith('image/')) base64Data = await compressImage(base64DataRaw);

        const apiKey = "";
        const promptText = `Ekstrak data dari dokumen tagihan/pajak/kwitansi ini ke format JSON. ATURAN PENTING: 1. Untuk 'nilaiPajak', cari nominal JUMLAH SETOR. JIKA ADA dua angka nol di belakang koma (misal ,00 atau .00) ABAIKAN dua angka nol tersebut. 2. WAJIB sinkronkan angka nominal dengan kalimat/huruf "Terbilang" pada kuitansi agar valid. Jika beda, ikuti yang terbilang. 3. Hilangkan semua titik/koma pada output 'nilaiPajak' (jadikan angka bulat). 4. 'tanggal' format YYYY-MM-DD. 5. 'jenis' pilih HANYA SATU: PPN, PPh 21, PPh 22, PPh 23, PPh Final.`;

        const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-preview-09-2025:generateContent?key=${apiKey}`, {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{ parts: [{ text: promptText }, { inlineData: { mimeType: finalMimeType, data: base64Data.split(',')[1] } }] }],
            generationConfig: { 
              responseMimeType: "application/json",
              responseSchema: { type: "OBJECT", properties: { tanggal: { type: "STRING" }, vendor: { type: "STRING" }, npwp: { type: "STRING" }, nilaiPajak: { type: "STRING" }, jenis: { type: "STRING" }, kodeBilling: { type: "STRING" }, ntpn: { type: "STRING" }, uraian: { type: "STRING" } } }
            }
          })
        });

        const result = await response.json();
        const textResult = result.candidates?.[0]?.content?.parts?.[0]?.text;
        
        if (textResult) {
          let cleanJson = textResult.replace(/```json/g, '').replace(/```/g, '').trim();
          let data;
          try { data = JSON.parse(cleanJson); } catch(err) { continue; }

          const rawPajak = data.nilaiPajak ? String(data.nilaiPajak).replace(/[^0-9]/g, '') : '';
          const pajakVal = rawPajak ? parseInt(rawPajak, 10) : 0;
          const jenisVal = data.jenis && ["PPN", "PPh 21", "PPh 22", "PPh 23", "PPh Final"].includes(data.jenis) ? data.jenis : 'PPN';
          const brutoVal = hitungBrutoDariPajak(pajakVal, jenisVal);

          const vendorName = data.vendor || 'VENDOR TIDAK TERBACA';
          const tgl = data.tanggal || new Date().toISOString().split('T')[0];
          const extractedBilling = data.kodeBilling || '';
          
          let isDuplicate = false;
          
          if (extractedBilling && extractedBilling.trim() !== '') {
             isDuplicate = transactions.some(t => t.kodeBilling === extractedBilling) || addedInThisBatch.some(t => t.kodeBilling === extractedBilling);
          } else {
             const existInDB = transactions.some(t => t.vendor.trim().toLowerCase() === vendorName.trim().toLowerCase() && t.tanggal === tgl && t.jenis === jenisVal && t.nilaiPajak === pajakVal);
             const existInBatch = addedInThisBatch.some(t => t.vendor.trim().toLowerCase() === vendorName.trim().toLowerCase() && t.tanggal === tgl && t.jenis === jenisVal && t.nilaiPajak === pajakVal);
             isDuplicate = existInDB || existInBatch;
          }

          if (isDuplicate) { skippedCount++; continue; }

          addedInThisBatch.push({ kodeBilling: extractedBilling, vendor: vendorName, tanggal: tgl, jenis: jenisVal, nilaiPajak: pajakVal });

          const newTx = {
            tanggal: tgl, vendor: vendorName, npwp: data.npwp || '', bruto: brutoVal, isTermasukPPN: false, 
            jenis: jenisVal, kodeBilling: data.kodeBilling || '', ntpn: data.ntpn || '', uraian: data.uraian || '',
            nilaiPajak: pajakVal, metodeBayar: 'LS/Transfer', arsipName: file.name, arsipUrl: base64Data, 
            setor: !!(data.ntpn && data.ntpn.length >= 10), lapor: false, createdAt: new Date().toISOString()
          };
          
          const encryptedTx = await encryptPayload(newTx);
          const docRef = await addDoc(collection(db, 'artifacts', appId, 'public', 'data', 'ekapal_transactions'), encryptedTx);
          setTransactions(prev => [...prev, { ...newTx, id: docRef.id }].sort((a, b) => new Date(a.tanggal) - new Date(b.tanggal)));
          successCount++;
        }
      } catch (err) { console.error(`Error processing ${file.name}:`, err); }
      await new Promise(r => setTimeout(r, 2000));
    }
    
    setBatchProgress({ isRunning: false, current: 0, total: 0, type: '' });
    if (skippedCount > 0) showToast(`Selesai! Tersimpan: ${successCount}. Dilewati (Ganda): ${skippedCount}`, 'success');
    else showToast(`Selesai! Berhasil mengekstrak ${successCount} dokumen.`, 'success');
    e.target.value = null;
  };

  const handleAutoFillNtpn = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    if (file.size > 10485760) return showToast("Ukuran file maksimal 10MB.", "error");

    setIsExtractingNtpn(true); showToast("Sistem sedang memindai NTPN...", "info");

    try {
      const reader = new FileReader();
      reader.readAsDataURL(file);
      reader.onload = async () => {
        try {
          let base64Data = reader.result;
          const finalMimeType = file.type.startsWith('image/') ? 'image/jpeg' : file.type;
          if (file.type.startsWith('image/')) base64Data = await compressImage(base64Data);
          
          const apiKey = ""; 
          const promptText = `Ekstrak Nomor Transaksi Penerimaan Negara (NTPN). Balasan JSON: { "ntpn": "16_karakter" }`;

          const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-preview-09-2025:generateContent?key=${apiKey}`, {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              contents: [{ parts: [{ text: promptText }, { inlineData: { mimeType: finalMimeType, data: base64Data.split(',')[1] } }] }],
              generationConfig: { responseMimeType: "application/json" }
            })
          });

          const result = await response.json();
          const textResult = result.candidates?.[0]?.content?.parts?.[0]?.text;
          
          if (textResult) {
            let cleanJson = textResult.replace(/```json/g, '').replace(/```/g, '').trim();
            const data = JSON.parse(cleanJson);
            if (data.ntpn && data.ntpn.length >= 10) {
              setNtpnModal(prev => ({ ...prev, ntpnInput: data.ntpn.toUpperCase() }));
              showToast("NTPN berhasil diekstrak!", "success");
            } else { showToast("NTPN tidak ditemukan.", "error"); }
          }
        } catch (apiError) { console.error(apiError); showToast("Gagal membaca bukti bayar.", "error"); } 
        finally { setIsExtractingNtpn(false); }
      };
    } catch (err) { setIsExtractingNtpn(false); }
    e.target.value = null;
  };

  const handleBatchSyncNTPN = async (e) => {
    const files = Array.from(e.target.files);
    if (files.length === 0) return;
    
    setBatchProgress({ isRunning: true, current: 0, total: files.length, type: 'Sinkronisasi NTPN' });
    let successCount = 0;

    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      setBatchProgress(prev => ({ ...prev, current: i + 1 }));
      if (file.size > 10485760) continue;

      try {
        const base64DataRaw = await new Promise((resolve) => {
          const reader = new FileReader(); reader.onload = (ev) => resolve(ev.target.result); reader.readAsDataURL(file);
        });
        
        let base64Data = base64DataRaw;
        const finalMimeType = file.type.startsWith('image/') ? 'image/jpeg' : file.type;
        if (file.type.startsWith('image/')) base64Data = await compressImage(base64DataRaw);

        const apiKey = "";
        const promptText = `Ekstrak 'kodeBilling' dan 'ntpn'. JSON: { "kodeBilling": "kode", "ntpn": "ntpn" }`;

        const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-preview-09-2025:generateContent?key=${apiKey}`, {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{ parts: [{ text: promptText }, { inlineData: { mimeType: finalMimeType, data: base64Data.split(',')[1] } }] }],
            generationConfig: { responseMimeType: "application/json" }
          })
        });

        const result = await response.json();
        const textResult = result.candidates?.[0]?.content?.parts?.[0]?.text;
        
        if (textResult) {
          let cleanJson = textResult.replace(/```json/g, '').replace(/```/g, '').trim();
          let data;
          try { data = JSON.parse(cleanJson); } catch(err) { continue; }
          
          if (data.kodeBilling && data.ntpn && data.ntpn.length >= 10) {
            const targetTx = transactions.find(t => t.kodeBilling === data.kodeBilling);
            if (targetTx && !targetTx.setor) {
              const docRef = doc(db, 'artifacts', appId, 'public', 'data', 'ekapal_transactions', targetTx.id);
              const updatedTxData = { ...targetTx, setor: true, ntpn: data.ntpn.toUpperCase() };
              delete updatedTxData.id;
              const encryptedTx = await encryptPayload(updatedTxData);
              await setDoc(docRef, encryptedTx);
              setTransactions(prev => prev.map(t => t.id === targetTx.id ? { ...updatedTxData, id: targetTx.id } : t));
              successCount++;
            }
          }
        }
      } catch (err) { console.error(`Error processing ${file.name}:`, err); }
      await new Promise(r => setTimeout(r, 2000));
    }
    
    setBatchProgress({ isRunning: false, current: 0, total: 0, type: '' });
    showToast(`Berhasil sinkron ${successCount} dokumen.`, 'success');
    e.target.value = null;
  };

  const handleSimpan = async (e, forceSave = false) => {
    if (e) e.preventDefault();
    if (!fbUser) return;

    if (formData.kodeBilling && formData.kodeBilling.trim() !== '') {
      const isBillingExist = transactions.some(t => t.id !== formData.id && t.kodeBilling === formData.kodeBilling);
      if (isBillingExist) return showToast("Gagal: Kode Billing ini sudah terdaftar di transaksi lain!", "error");
    }

    if (!forceSave) {
      const isDuplicate = transactions.some(t =>
        t.id !== formData.id && t.vendor.trim().toLowerCase() === formData.vendor.trim().toLowerCase() &&
        t.tanggal === formData.tanggal && t.jenis === formData.jenis && t.nilaiPajak === (parseInt(formData.nilaiPajak, 10) || 0)
      );
      if (isDuplicate) return setConfirmDuplicate({ isOpen: true });
    }

    setIsLoading(true);
    try {
      const isSudahSetor = !!(formData.ntpn && formData.ntpn.trim().length >= 10);
      const payloadToSave = {
        tanggal: formData.tanggal, vendor: formData.vendor, npwp: formData.npwp,
        bruto: parseFloat(formData.bruto) || 0, isTermasukPPN: formData.isTermasukPPN, 
        jenis: formData.jenis, kodeBilling: formData.kodeBilling,
        ntpn: formData.ntpn ? formData.ntpn.toUpperCase() : '', uraian: formData.uraian,
        nilaiPajak: parseInt(formData.nilaiPajak, 10) || 0,
        arsipName: formData.arsipName, arsipUrl: formData.arsipUrl,
        setor: isSudahSetor, lapor: isSudahSetor ? formData.lapor : false,
        createdAt: formData.id ? undefined : new Date().toISOString()
      };

      const encryptedData = await encryptPayload(payloadToSave);

      if (formData.id) {
        await setDoc(doc(db, 'artifacts', appId, 'public', 'data', 'ekapal_transactions', formData.id), encryptedData);
        setTransactions(prev => prev.map(t => t.id === formData.id ? { ...payloadToSave, id: formData.id } : t).sort((a, b) => new Date(a.tanggal) - new Date(b.tanggal)));
        showToast("Data berhasil diperbarui!", "success");
      } else {
        const docRef = await addDoc(collection(db, 'artifacts', appId, 'public', 'data', 'ekapal_transactions'), encryptedData);
        setTransactions(prev => [...prev, { ...payloadToSave, id: docRef.id }].sort((a, b) => new Date(a.tanggal) - new Date(b.tanggal)));
        showToast("Data berhasil disimpan!", "success");
      }
      setIsModalOpen(false);
    } catch (error) { 
      showToast(error.message?.includes("1 MiB") ? "Gagal: File terlalu besar meskipun sudah dikompresi." : "Gagal menyimpan data ke sistem.", "error"); 
    } finally { setIsLoading(false); }
  };

  const toggleStatus = async (id, field) => {
    if (!fbUser) return;
    const tx = transactions.find(t => t.id === id);
    if (!tx) return;
    if (field === 'setor' && !tx.setor) return setNtpnModal({ isOpen: true, txId: id, ntpnInput: '' });

    try {
      const docRef = doc(db, 'artifacts', appId, 'public', 'data', 'ekapal_transactions', id);
      const updatedTx = { ...tx };
      delete updatedTx.id;

      if (field === 'setor' && tx.setor) { updatedTx.setor = false; updatedTx.lapor = false; updatedTx.ntpn = ''; } 
      else if (field === 'lapor') { updatedTx.lapor = !tx.lapor; updatedTx.setor = true; } 
      else { updatedTx[field] = !tx[field]; }
      
      const encryptedData = await encryptPayload(updatedTx);
      await setDoc(docRef, encryptedData);
      setTransactions(prev => prev.map(t => t.id === id ? { ...updatedTx, id } : t));
      showToast("Status berhasil diubah.", "success");
    } catch (error) { showToast("Gagal mengubah status.", "error"); }
  };

  const submitNtpn = async () => {
    if (ntpnModal.ntpnInput.length < 10) return showToast("NTPN harus valid!", "error");
    if (!fbUser) return;
    try {
      const docRef = doc(db, 'artifacts', appId, 'public', 'data', 'ekapal_transactions', ntpnModal.txId);
      const tx = transactions.find(t => t.id === ntpnModal.txId);
      const updatedTx = { ...tx, setor: true, ntpn: ntpnModal.ntpnInput.toUpperCase() };
      delete updatedTx.id;
      const encryptedData = await encryptPayload(updatedTx);
      await setDoc(docRef, encryptedData);
      setTransactions(prev => prev.map(t => t.id === ntpnModal.txId ? { ...updatedTx, id: ntpnModal.txId } : t));
      showToast("Setoran divalidasi.", "success");
      setNtpnModal({ isOpen: false, txId: null, ntpnInput: '' });
    } catch (error) { showToast("Gagal memvalidasi setoran.", "error"); }
  };

  const handleExportExcel = async () => {
    if (filteredTransactions.length === 0) return showToast("Tidak ada data untuk diunduh.", "error");
    showToast("Sedang menyiapkan file Excel...", "info");
    try {
      if (!window.XLSX) {
        await new Promise((resolve, reject) => {
          const script = document.createElement('script');
          script.src = 'https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js';
          script.onload = resolve; script.onerror = reject; document.body.appendChild(script);
        });
      }

      const excelData = filteredTransactions.map((tx, index) => ({
        'No': index + 1, 'Tanggal': tx.tanggal, 'Vendor': tx.vendor,
        'NPWP': tx.npwp, 'Nilai Invoice/DPP (Rp)': tx.bruto, 'Termasuk PPN': tx.isTermasukPPN ? 'Ya' : 'Tidak',
        'Jenis Pajak': tx.jenis, 'Nilai Pajak (Rp)': tx.nilaiPajak,
        'Kode Billing': tx.kodeBilling || '-', 'Status Setor': tx.setor ? 'Disetor' : 'Belum Setor',
        'NTPN': tx.ntpn || '-', 'Uraian': tx.uraian || '-'
      }));

      const worksheet = window.XLSX.utils.json_to_sheet(excelData);
      worksheet['!cols'] = [ { wch: 5 }, { wch: 12 }, { wch: 30 }, { wch: 20 }, { wch: 18 }, { wch: 12 }, { wch: 12 }, { wch: 18 }, { wch: 20 }, { wch: 15 }, { wch: 20 }, { wch: 40 } ];
      const workbook = window.XLSX.utils.book_new();
      window.XLSX.utils.book_append_sheet(workbook, worksheet, "Data_Pajak");
      window.XLSX.writeFile(workbook, `Rekap_EKAPAL_${filterBulan || 'Semua'}.xlsx`);
      showToast("Berhasil mengunduh Excel (.xlsx)!", "success");
    } catch (error) { showToast("Gagal mengunduh Excel.", "error"); }
  };

  const handleSaveUser = async (e) => {
    e.preventDefault();
    if (!fbUser) return;
    setIsLoading(true);
    try {
      const updateData = { name: userFormData.name, username: userFormData.username.toLowerCase(), role: userFormData.role };
      if (userFormData.password) updateData.password = await hashPassword(userFormData.password);

      if (userFormData.id) {
        await updateDoc(doc(db, 'artifacts', appId, 'public', 'data', 'ekapal_users', userFormData.id), updateData); 
        setUsers(prev => prev.map(u => u.id === userFormData.id ? { ...u, ...updateData } : u));
        showToast("Pengguna berhasil diperbarui.", "success");
      } else {
        if (!userFormData.password) throw new Error("Password wajib diisi!");
        const docRef = await addDoc(collection(db, 'artifacts', appId, 'public', 'data', 'ekapal_users'), updateData);
        setUsers(prev => [...prev, { ...updateData, id: docRef.id }]);
        showToast("Pengguna berhasil ditambahkan.", "success");
      }
      setIsUserModalOpen(false);
    } catch (error) { showToast(error.message || "Gagal menyimpan pengguna.", "error"); } 
    finally { setIsLoading(false); }
  };

  const executeDeleteUser = async () => {
    if (!fbUser || !confirmDeleteUser.userId) return;
    try { 
      await deleteDoc(doc(db, 'artifacts', appId, 'public', 'data', 'ekapal_users', confirmDeleteUser.userId)); 
      setUsers(prev => prev.filter(u => u.id !== confirmDeleteUser.userId));
      showToast("Pengguna dihapus.", "success"); setConfirmDeleteUser({ isOpen: false, userId: null });
    } catch (error) { showToast("Gagal menghapus pengguna.", "error"); }
  };

  const handleLoginSubmit = async (e) => {
    e.preventDefault(); setLoginError(''); setIsLoading(true);
    setTimeout(async () => {
      const hashedInputPassword = await hashPassword(loginForm.password);
      const foundUser = users.find(u => u.username === loginForm.username.toLowerCase() && u.password === hashedInputPassword);
      
      if (foundUser) {
        if (loginForm.rememberMe) localStorage.setItem('ekapal_saved_username', foundUser.username); 
        else localStorage.removeItem('ekapal_saved_username');
        
        const sessionData = { isAuthenticated: true, role: foundUser.role, name: foundUser.name, username: foundUser.username };
        localStorage.setItem('ekapal_session', JSON.stringify(sessionData));
        setAppAuth(sessionData);
        setActiveMenu(foundUser.role === 'admin' ? 'pengaturan' : 'dashboard');
      } else { setLoginError('ID Pengguna atau Kata Sandi tidak valid.'); }
      setIsLoading(false);
    }, 800);
  };

  const executeLogout = () => {
    localStorage.removeItem('ekapal_session');
    setAppAuth({ isAuthenticated: false, role: '', name: '', username: '' }); 
    setActiveMenu('dashboard');
    setLoginForm({ username: localStorage.getItem('ekapal_saved_username') || '', password: '', rememberMe: !!localStorage.getItem('ekapal_saved_username') });
    setIsLogoutModalOpen(false);
  };

  const filteredTransactions = useMemo(() => {
    return transactions.filter(t => {
      const matchSearch = t.vendor.toLowerCase().includes(searchTerm.toLowerCase()) || (t.kodeBilling && t.kodeBilling.includes(searchTerm));
      const matchBulan = filterBulan ? t.tanggal.startsWith(filterBulan) : true;
      return matchSearch && matchBulan;
    });
  }, [transactions, searchTerm, filterBulan]);

  const stats = useMemo(() => {
    const totalPajak = filteredTransactions.reduce((acc, curr) => acc + curr.nilaiPajak, 0);
    const belumSetor = filteredTransactions.filter(t => !t.setor).length;
    const belumLapor = filteredTransactions.filter(t => t.setor && !t.lapor).length;
    return { totalPajak, belumSetor, belumLapor };
  }, [filteredTransactions]);

  const overdueTransactions = useMemo(() => {
    const today = new Date();
    return transactions.filter(t => {
      if (t.setor) return false; 
      const txDate = new Date(t.tanggal);
      const diffDays = Math.ceil(Math.abs(today - txDate) / (1000 * 60 * 60 * 24));
      return diffDays >= 7; 
    });
  }, [transactions]);

  // Kalkulasi data untuk Diagram Sebaran Pajak
  const chartData = useMemo(() => {
    const total = filteredTransactions.reduce((acc, curr) => acc + curr.nilaiPajak, 0);
    const baseColors = {
      'PPN': 'from-[#0B1E3F] to-indigo-800 dark:from-indigo-600 dark:to-indigo-400',
      'PPh 21': 'from-slate-500 to-slate-400 dark:from-slate-600 dark:to-slate-500',
      'PPh 22': 'from-slate-400 to-slate-300 dark:from-slate-700 dark:to-slate-600',
      'PPh 23': 'from-blue-700 to-blue-500 dark:from-blue-600 dark:to-blue-400',
      'PPh Final': 'from-[#2BB673] to-emerald-400'
    };
    const labels = { 'PPN': 'PPN', 'PPh 21': 'PPh 21', 'PPh 22': 'PPh 22', 'PPh 23': 'PPh 23', 'PPh Final': 'Final' };

    if (total === 0) {
      return Object.keys(baseColors).map(key => ({ label: labels[key], value: 0, color: baseColors[key] }));
    }

    let sums = { 'PPN': 0, 'PPh 21': 0, 'PPh 22': 0, 'PPh 23': 0, 'PPh Final': 0 };
    filteredTransactions.forEach(t => {
      if (sums[t.jenis] !== undefined) sums[t.jenis] += t.nilaiPajak;
    });

    return Object.keys(sums).map(key => ({
      label: labels[key],
      value: Math.round((sums[key] / total) * 100),
      color: baseColors[key]
    }));
  }, [filteredTransactions]);

  const formatRupiah = (angka) => new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', minimumFractionDigits: 0 }).format(angka);

  // --- LOGIN SCREEN ---
  if (!appAuth.isAuthenticated) {
    return (
      <div className="min-h-[100dvh] bg-gradient-to-br from-[#09152C] via-[#0D2247] to-[#050C1A] flex flex-col items-center justify-center p-4 py-8 font-sans relative overflow-y-auto overflow-x-hidden selection:bg-[#2BB673]/30">
        <div className="absolute inset-0 bg-[url('https://www.transparenttextures.com/patterns/cubes.png')] opacity-5 mix-blend-overlay pointer-events-none"></div>
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_top,_var(--tw-gradient-stops))] from-[#2BB673]/10 via-transparent to-transparent pointer-events-none"></div>

        {toast.show && (
          <div className={`fixed top-6 left-1/2 -translate-x-1/2 z-[100] animate-in slide-in-from-top flex items-center gap-2.5 px-6 py-4 rounded-2xl shadow-2xl font-medium text-sm text-white backdrop-blur-md border ${toast.type === 'error' ? 'bg-rose-500/90 border-rose-400/50 shadow-rose-500/20' : 'bg-[#2BB673]/90 border-[#2BB673]/50 shadow-[#2BB673]/20'}`}>
            {toast.type === 'error' ? <AlertTriangle className="w-5 h-5"/> : <CheckCircle2 className="w-5 h-5"/>}
            {toast.message}
          </div>
        )}

        {/* Decorative Background Elements */}
        <div className="fixed w-[600px] h-[600px] bg-[#2BB673]/10 rounded-full blur-[120px] top-[-200px] left-[-200px] pointer-events-none"></div>
        <div className="fixed w-[400px] h-[400px] bg-blue-500/10 rounded-full blur-[100px] bottom-[-100px] right-[-100px] pointer-events-none"></div>

        <Building2 className="fixed top-10 left-4 md:left-10 w-32 h-32 md:w-56 md:h-56 text-white opacity-[0.02] -rotate-12 pointer-events-none transition-transform duration-1000" />
        <Calculator className="fixed bottom-20 right-8 md:right-16 w-28 h-28 md:w-52 md:h-52 text-white opacity-[0.02] rotate-6 pointer-events-none transition-transform duration-1000" />

        <div className="max-w-md w-full bg-white/95 backdrop-blur-2xl rounded-[2rem] shadow-[0_30px_60px_-15px_rgba(0,0,0,0.5)] overflow-hidden animate-in zoom-in-95 duration-700 ease-out relative z-10 flex flex-col my-auto shrink-0 border border-white/20">
          <div className="p-10 pb-8 flex flex-col items-center relative">
            <div className="absolute top-0 left-0 right-0 h-1.5 bg-gradient-to-r from-[#2BB673] to-[#1d8a55]"></div>
            <div className="w-20 h-20 bg-gradient-to-br from-[#0B1E3F] to-[#163673] rounded-3xl flex items-center justify-center mb-6 shadow-xl shadow-[#0B1E3F]/30 border border-white/10 relative group">
              <div className="absolute inset-0 bg-[#2BB673] blur-xl opacity-20 group-hover:opacity-40 transition-opacity duration-500 rounded-full"></div>
              <Building2 className="w-10 h-10 text-[#2BB673] relative z-10" />
            </div>
            <h2 className="text-[10px] font-bold text-[#2BB673] tracking-[0.25em] uppercase mb-2">RSUD Kabupaten Lebong</h2>
            <h1 className="text-4xl font-black text-slate-900 tracking-tight">E-KAPAL</h1>
            <p className="text-sm text-slate-500 mt-2 font-medium text-center tracking-wide">Katalog Pajak & Arsip Digital</p>
          </div>

          <form onSubmit={handleLoginSubmit} className="p-10 pt-2 space-y-7 relative z-10">
            {loginError && (
              <div className="p-4 bg-rose-50 border border-rose-200 text-rose-600 text-xs font-medium rounded-2xl flex items-center gap-3 shadow-sm animate-in slide-in-from-top-2">
                <AlertTriangle className="w-5 h-5 shrink-0 text-rose-500" /> {loginError}
              </div>
            )}
            <div className="space-y-6">
              <div className="space-y-2 group">
                <label className="text-[11px] font-bold text-slate-500 uppercase tracking-wider ml-1 group-focus-within:text-[#2BB673] transition-colors">ID Pengguna</label>
                <div className="relative flex items-center">
                  <User className="w-5 h-5 text-slate-400 absolute left-4 group-focus-within:text-[#2BB673] transition-colors" />
                  <input type="text" required autoFocus className="w-full pl-12 pr-4 py-3.5 bg-slate-50/50 border border-slate-200 rounded-2xl focus:bg-white focus:ring-4 focus:ring-[#2BB673]/10 focus:border-[#2BB673] outline-none transition-all duration-300 text-sm font-medium text-slate-800 placeholder:text-slate-400" placeholder="Masukkan ID pengguna" value={loginForm.username} onChange={(e) => setLoginForm({...loginForm, username: e.target.value})} />
                </div>
              </div>
              <div className="space-y-2 group">
                <label className="text-[11px] font-bold text-slate-500 uppercase tracking-wider ml-1 group-focus-within:text-[#2BB673] transition-colors">Kata Sandi</label>
                <div className="relative flex items-center">
                  <Lock className="w-5 h-5 text-slate-400 absolute left-4 group-focus-within:text-[#2BB673] transition-colors" />
                  <input type={showPassword ? "text" : "password"} required className="w-full pl-12 pr-12 py-3.5 bg-slate-50/50 border border-slate-200 rounded-2xl focus:bg-white focus:ring-4 focus:ring-[#2BB673]/10 focus:border-[#2BB673] outline-none transition-all duration-300 text-sm font-medium text-slate-800 placeholder:text-slate-400 tracking-wide" placeholder="••••••" value={loginForm.password} onChange={(e) => setLoginForm({...loginForm, password: e.target.value})} />
                  <button type="button" onClick={() => setShowPassword(!showPassword)} className="absolute right-3 p-2 text-slate-400 hover:text-[#2BB673] hover:bg-[#2BB673]/10 rounded-xl transition-colors">{showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}</button>
                </div>
              </div>
              <div className="flex items-center justify-between text-xs pt-1 px-1">
                <label className="flex items-center gap-2.5 cursor-pointer text-slate-500 hover:text-slate-800 transition-colors">
                  <div className="relative flex items-center justify-center">
                     <input type="checkbox" checked={loginForm.rememberMe} onChange={(e) => setLoginForm({...loginForm, rememberMe: e.target.checked})} className="peer w-5 h-5 bg-white border-2 border-slate-300 rounded text-[#2BB673] focus:ring-2 focus:ring-[#2BB673]/30 outline-none cursor-pointer appearance-none checked:bg-[#2BB673] checked:border-[#2BB673] transition-all" />
                     <Check className="w-3.5 h-3.5 text-white absolute pointer-events-none opacity-0 peer-checked:opacity-100 transition-opacity"/>
                  </div>
                  <span className="font-medium">Ingat Saya</span>
                </label>
                <button type="button" onClick={() => showToast('Silakan hubungi Administrator untuk reset password.', 'info')} className="font-medium text-slate-500 hover:text-[#2BB673] transition-colors">Lupa Password?</button>
              </div>
            </div>
            <button type="submit" disabled={isLoading || !fbUser} className="w-full py-4 bg-gradient-to-r from-[#2BB673] to-[#249F64] hover:from-[#249F64] hover:to-[#1d8a55] disabled:from-slate-300 disabled:to-slate-400 text-white rounded-2xl font-bold text-sm uppercase tracking-wider transition-all duration-300 shadow-lg shadow-[#2BB673]/30 hover:shadow-xl hover:shadow-[#2BB673]/40 transform active:scale-[0.98] flex items-center justify-center gap-2 mt-4 relative overflow-hidden group">
              <div className="absolute inset-0 bg-white/20 translate-x-[-100%] group-hover:translate-x-[100%] transition-transform duration-700 ease-in-out"></div>
              {isLoading ? <><Loader2 className="w-5 h-5 animate-spin" /> Sedang Masuk...</> : <><Lock className="w-4 h-4" /> MASUK SISTEM</>}
            </button>
          </form>
        </div>
        
        <div className="mt-12 w-full text-center text-slate-400/60 text-xs font-medium space-y-2 relative z-10 shrink-0">
           <p className="tracking-widest uppercase text-[10px]">© 2026 RSUD Kabupaten Lebong</p>
        </div>
      </div>
    );
  }

  // --- MAIN APP RENDER ---
  return (
    <div className={`${isDarkMode ? 'dark' : ''} transition-colors duration-500 ease-in-out selection:bg-[#2BB673]/30 fixed inset-0 w-full h-full overflow-hidden`}>
      <div className="flex h-full w-full bg-[#F8FAFC] dark:bg-[#0A0F1C] font-sans text-slate-800 dark:text-slate-200 relative">
        
        {/* Decorative App Background */}
        <div className="absolute top-0 right-0 w-[500px] h-[500px] bg-[#2BB673]/5 dark:bg-[#2BB673]/10 rounded-full blur-[120px] pointer-events-none -z-10"></div>
        <div className="absolute bottom-0 left-0 w-[400px] h-[400px] bg-indigo-500/5 dark:bg-indigo-500/10 rounded-full blur-[100px] pointer-events-none -z-10"></div>

        {toast.show && (
          <div className={`fixed top-6 left-1/2 -translate-x-1/2 z-[100] animate-in slide-in-from-top flex items-center gap-2.5 px-5 py-3.5 rounded-2xl shadow-xl font-medium text-sm text-white backdrop-blur-md border ${toast.type === 'error' ? 'bg-rose-500/90 border-rose-400/50' : 'bg-[#2BB673]/90 border-[#2BB673]/50'}`}>
            {toast.type === 'error' ? <AlertTriangle className="w-5 h-5"/> : <CheckCircle2 className="w-5 h-5"/>}
            {toast.message}
          </div>
        )}

        {batchProgress.isRunning && (
          <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-[100] flex flex-col items-center justify-center animate-in fade-in p-6 text-center">
            <div className="bg-white dark:bg-slate-900 p-8 rounded-3xl shadow-2xl max-w-sm w-full border border-white/20 dark:border-slate-700 flex flex-col items-center relative overflow-hidden">
              <div className="absolute top-0 left-0 right-0 h-1 bg-gradient-to-r from-blue-500 via-[#2BB673] to-purple-500"></div>
              <Loader2 className="w-12 h-12 text-[#2BB673] animate-spin mb-5 drop-shadow-md" />
              <h3 className="text-xl font-black text-slate-900 dark:text-white mb-2 tracking-tight">{batchProgress.type}</h3>
              <p className="text-slate-500 dark:text-slate-400 font-medium text-sm">Memproses dokumen ke-<strong>{batchProgress.current}</strong> dari <strong>{batchProgress.total}</strong>...</p>
              <div className="w-full bg-slate-100 dark:bg-slate-800 rounded-full h-2.5 mt-6 overflow-hidden">
                <div className="bg-gradient-to-r from-[#2BB673] to-[#1d8a55] h-full transition-all duration-300 rounded-full" style={{ width: `${(batchProgress.current / batchProgress.total) * 100}%` }}></div>
              </div>
              <p className="text-[10px] text-amber-600 dark:text-amber-400 mt-5 font-bold flex items-center justify-center gap-1.5 bg-amber-50 dark:bg-amber-500/10 px-3 py-1.5 rounded-lg w-full">
                <AlertTriangle className="w-3.5 h-3.5"/> Jangan tutup aplikasi ini.
              </p>
            </div>
          </div>
        )}

        {/* --- SIDEBAR (DESKTOP) --- */}
        <aside className="hidden md:flex w-[260px] h-full bg-[#0A1628] dark:bg-[#070E1A] text-slate-300 flex-col shadow-2xl z-40 border-r border-slate-800/50 shrink-0 relative">
          <div className="absolute inset-0 bg-[url('https://www.transparenttextures.com/patterns/cubes.png')] opacity-5 pointer-events-none mix-blend-overlay"></div>
          
          <div className="h-24 flex items-center px-7 border-b border-white/5 shrink-0 relative z-10">
            <div className="flex items-center gap-3.5 text-white w-full">
              <div className="w-11 h-11 bg-gradient-to-br from-[#2BB673] to-[#1d8a55] rounded-xl flex items-center justify-center shadow-lg shadow-[#2BB673]/20">
                <Building2 className="w-6 h-6 text-white" />
              </div>
              <div className="flex flex-col">
                 <span className="font-black text-xl tracking-tight text-white leading-none">E-KAPAL</span>
                 <span className="text-[9px] text-[#2BB673] font-bold tracking-[0.2em] uppercase mt-1">RSUD Lebong</span>
              </div>
            </div>
          </div>

          <div className="flex-1 py-8 px-4 flex flex-col gap-2 overflow-y-auto relative z-10">
            <p className="px-4 text-[10px] font-bold text-slate-500 uppercase tracking-widest mb-2">Menu Navigasi</p>
            {[
              { id: 'dashboard', icon: LayoutDashboard, label: 'Dashboard' },
              { id: 'transaksi', icon: FileArchive, label: 'Arsip Transaksi', badge: stats.belumSetor > 0 ? stats.belumSetor : null },
              { id: 'panduan', icon: BookOpen, label: 'Buku Pintar' },
              ...(appAuth.role === 'admin' ? [{ id: 'pengaturan', icon: Settings, label: 'Manajemen Akun' }] : [])
            ].map(item => (
              <button key={item.id} type="button" onClick={() => setActiveMenu(item.id)} className={`flex items-center gap-3.5 px-4 py-3.5 rounded-2xl transition-all duration-300 relative group overflow-hidden ${activeMenu === item.id ? 'text-white' : 'text-slate-400 hover:text-white'}`}>
                {activeMenu === item.id && <div className="absolute inset-0 bg-gradient-to-r from-[#2BB673]/20 to-transparent border-l-4 border-[#2BB673]"></div>}
                {activeMenu !== item.id && <div className="absolute inset-0 bg-white/5 translate-x-[-100%] group-hover:translate-x-0 transition-transform duration-300"></div>}
                <item.icon className={`w-5 h-5 relative z-10 transition-colors ${activeMenu === item.id ? 'text-[#2BB673]' : ''}`} /> 
                <span className="font-medium text-sm relative z-10">{item.label}</span>
                {item.badge && <span className="ml-auto bg-rose-500 text-white text-[10px] font-bold px-2 py-0.5 rounded-full relative z-10 shadow-sm">{item.badge}</span>}
              </button>
            ))}
          </div>

          <div className="p-5 border-t border-white/5 shrink-0 relative z-10">
            <div className="flex items-center gap-3 bg-white/5 hover:bg-white/10 transition-colors p-3.5 rounded-2xl border border-white/5 backdrop-blur-sm">
              <div className="w-10 h-10 rounded-xl flex items-center justify-center text-white font-bold bg-gradient-to-br from-slate-700 to-slate-800 shadow-inner border border-white/10">
                {appAuth.role === 'staf' ? 'ST' : appAuth.role === 'admin' ? 'AD' : 'BD'}
              </div>
              <div className="flex-1 overflow-hidden">
                <p className="text-sm font-bold text-white truncate">{appAuth.name}</p>
                <p className="text-[10px] text-[#2BB673] uppercase tracking-wider font-bold mt-0.5">{appAuth.role}</p>
              </div>
              <button type="button" onClick={() => setIsLogoutModalOpen(true)} className="p-2 text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 rounded-xl transition-all">
                <LogOut className="w-4 h-4" />
              </button>
            </div>
          </div>
        </aside>

        {/* --- MAIN CONTENT --- */}
        <main className="flex-1 flex flex-col h-full w-full overflow-hidden relative z-10">

          <header className="h-16 md:h-24 bg-white/80 dark:bg-[#0A0F1C]/80 backdrop-blur-xl border-b border-slate-200/60 dark:border-slate-800/60 flex items-center justify-between px-4 md:px-8 shrink-0 z-30 transition-colors">
            <div className="md:hidden flex items-center gap-3 z-10">
              <div className="w-10 h-10 rounded-xl flex items-center justify-center text-white font-bold bg-gradient-to-br from-[#2BB673] to-[#1d8a55] shadow-md text-xs">
                {appAuth.role === 'staf' ? 'ST' : appAuth.role === 'admin' ? 'AD' : 'BD'}
              </div>
              <div className="flex flex-col justify-center">
                <span className="text-[9px] text-[#2BB673] font-bold uppercase tracking-wider mb-0.5">{appAuth.role}</span>
                <span className="text-sm font-black text-slate-900 dark:text-white truncate max-w-[130px] leading-none">{appAuth.name}</span>
              </div>
            </div>

            <div className="hidden md:flex flex-col">
              <h2 className="text-2xl font-black text-slate-900 dark:text-white tracking-tight capitalize flex items-center gap-3">
                {activeMenu.replace('-', ' ')}
                <span className="text-[9px] bg-emerald-50 text-emerald-600 dark:bg-emerald-500/10 dark:text-emerald-400 px-2.5 py-1 rounded-md tracking-wider border border-emerald-200/50 dark:border-emerald-500/20 font-bold uppercase flex items-center gap-1 shadow-sm"><Lock className="w-3 h-3"/> Secure</span>
              </h2>
            </div>

            <div className="flex items-center gap-2 md:gap-4 ml-auto z-10">
              <div className="hidden md:block relative group">
                <input type="text" placeholder="Cari data arsip atau billing..."
                  className="pl-11 pr-4 py-2.5 bg-slate-100/50 dark:bg-slate-800/50 border border-transparent hover:border-slate-200 dark:hover:border-slate-700 rounded-full text-sm focus:bg-white dark:focus:bg-slate-900 focus:ring-4 focus:ring-[#2BB673]/10 focus:border-[#2BB673] w-72 transition-all font-medium dark:text-white"
                  value={searchTerm} onChange={(e) => setSearchTerm(e.target.value)}
                />
                <Search className="w-4 h-4 text-slate-400 absolute left-4 top-3.5 group-focus-within:text-[#2BB673] transition-colors" />
              </div>
              
              <button type="button" onClick={() => setIsDarkMode(!isDarkMode)} className="w-10 h-10 flex items-center justify-center text-slate-500 hover:text-[#2BB673] bg-slate-100/50 hover:bg-slate-200/50 dark:bg-slate-800/50 dark:hover:bg-slate-800 rounded-full transition-all">
                {isDarkMode ? <Sun className="w-5 h-5" /> : <Moon className="w-5 h-5" />}
              </button>

              <button type="button" onClick={() => fetchAllData(true)} disabled={isRefreshing} className="w-10 h-10 flex items-center justify-center text-slate-500 hover:text-[#2BB673] bg-slate-100/50 hover:bg-slate-200/50 dark:bg-slate-800/50 dark:hover:bg-slate-800 rounded-full transition-all" title="Sinkronisasi Data (Muat Ulang)">
                <RefreshCw className={`w-4 h-4 ${isRefreshing ? 'animate-spin text-[#2BB673]' : ''}`} />
              </button>

              <div className="relative" ref={notifRef}>
                <button type="button" onClick={() => setShowNotifications(!showNotifications)} className="w-10 h-10 flex items-center justify-center text-slate-500 hover:text-[#2BB673] bg-slate-100/50 hover:bg-slate-200/50 dark:bg-slate-800/50 dark:hover:bg-slate-800 rounded-full transition-all relative">
                  <Bell className="w-5 h-5" />
                  {overdueTransactions.length > 0 && <span className="absolute top-0 right-0 w-3 h-3 bg-rose-500 rounded-full border-2 border-white dark:border-slate-900 animate-pulse"></span>}
                </button>

                {showNotifications && (
                  <div className="absolute right-0 mt-3 w-80 bg-white/95 dark:bg-slate-900/95 backdrop-blur-xl rounded-2xl shadow-2xl border border-slate-200/60 dark:border-slate-800 overflow-hidden z-50 animate-in slide-in-from-top-4 origin-top-right">
                    <div className="p-4 bg-rose-50/80 dark:bg-rose-900/20 border-b border-rose-100 dark:border-rose-900/50 flex items-center gap-2">
                        <AlertTriangle className="w-4 h-4 text-rose-600 dark:text-rose-400" />
                        <span className="text-sm font-bold text-rose-700 dark:text-rose-400">Jatuh Tempo (7 Hari)</span>
                    </div>
                    <div className="max-h-72 overflow-y-auto p-2">
                      {overdueTransactions.length > 0 ? overdueTransactions.map(tx => (
                        <div key={tx.id} className="p-3 mb-1 rounded-xl hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer group">
                          <p className="text-sm font-bold text-slate-800 dark:text-slate-200 group-hover:text-[#2BB673] transition-colors">{tx.vendor}</p>
                          <div className="flex justify-between items-center mt-1">
                             <p className="text-[10px] text-slate-500">{tx.tanggal}</p>
                             <p className="text-xs font-black text-rose-500">{formatRupiah(tx.nilaiPajak)}</p>
                          </div>
                        </div>
                      )) : (
                        <div className="p-8 text-center text-sm text-slate-500 font-medium flex flex-col items-center gap-2">
                           <CheckCircle2 className="w-8 h-8 text-emerald-400 opacity-50"/>
                           Tidak ada tunggakan.
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>
            </div>
          </header>

          <div className="flex-1 w-full h-full overflow-y-auto scroll-smooth p-4 pb-32 md:pb-8 md:p-8 relative z-0">

            {/* TRANSAKSI VIEW */}
            {activeMenu === 'transaksi' && (
              <div className="md:bg-white dark:md:bg-[#0F172A] md:rounded-[2rem] md:shadow-[0_4px_20px_-4px_rgba(0,0,0,0.05)] md:border md:border-slate-200/60 dark:md:border-slate-800 flex flex-col min-h-full md:h-full animate-in fade-in slide-in-from-bottom-4 duration-500 overflow-hidden relative">
                <div className="hidden md:flex flex-col xl:flex-row p-6 lg:p-8 border-b border-slate-100 dark:border-slate-800 items-start xl:items-center justify-between gap-6 bg-white dark:bg-[#0F172A] shrink-0">
                  <div className="shrink-0">
                     <h3 className="text-xl font-black text-slate-900 dark:text-white">Arsip Transaksi</h3>
                     <p className="text-sm text-slate-500 dark:text-slate-400 font-medium mt-1">Kelola semua tagihan dan catatan pajak Anda.</p>
                  </div>
                  <div className="flex flex-wrap items-center justify-start xl:justify-end gap-3 w-full xl:w-auto">
                    <div className="bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl p-1 flex items-center shadow-sm shrink-0">
                       <Calendar className="w-4 h-4 text-slate-400 ml-2" />
                       <input type="month" value={filterBulan} onChange={(e) => setFilterBulan(e.target.value)} className="px-3 py-1.5 bg-transparent text-sm font-bold outline-none text-slate-700 dark:text-slate-200 cursor-pointer" />
                    </div>
                    
                    {/* Bulk Actions untuk Semua Role */}
                    <div className="flex flex-wrap items-center gap-2 border-l-2 border-slate-200 dark:border-slate-700 pl-3 ml-1 animate-in fade-in">
                      {selectedTxIds.length > 0 && (
                        <button type="button" onClick={() => { setBulkDeleteMode('selected'); setIsBulkDeleteModalOpen(true); }} className="px-4 py-2.5 bg-rose-50 text-rose-600 dark:bg-rose-500/10 dark:text-rose-400 rounded-xl text-sm font-bold hover:bg-rose-100 dark:hover:bg-rose-500/20 transition-colors flex items-center gap-2 border border-rose-200 dark:border-rose-500/20 shrink-0">
                          <Trash2 className="w-4 h-4" /> Hapus ({selectedTxIds.length})
                        </button>
                      )}
                      <button type="button" onClick={() => { setBulkDeleteMode('month'); setMonthToDelete(filterBulan); setIsBulkDeleteModalOpen(true); }} className="px-4 py-2.5 bg-slate-50 text-slate-600 dark:bg-slate-800 dark:text-slate-300 rounded-xl text-sm font-bold hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors flex items-center gap-2 border border-slate-200 dark:border-slate-600 shrink-0">
                        <Trash2 className="w-4 h-4 text-rose-500" /> Hapus per Bulan
                      </button>
                    </div>

                    {(appAuth.role === 'staf' || appAuth.role === 'admin') && (
                      <>
                        <input type="file" id="batch-input-upload" hidden multiple accept=".pdf,.jpg,.jpeg,.png" onChange={handleBatchAutoFill} />
                        <button type="button" onClick={() => document.getElementById('batch-input-upload').click()} className="px-4 py-2.5 bg-indigo-50 dark:bg-indigo-500/10 text-indigo-700 dark:text-indigo-400 rounded-xl text-sm font-bold hover:bg-indigo-100 dark:hover:bg-indigo-500/20 transition-colors flex items-center gap-2 shrink-0"><Layers className="w-4 h-4" /> Scan Massal</button>
                      </>
                    )}

                    {(appAuth.role === 'bendahara' || appAuth.role === 'admin') && (
                      <>
                        <input type="file" id="batch-ntpn-upload" hidden multiple accept=".pdf,.jpg,.jpeg,.png" onChange={handleBatchSyncNTPN} />
                        <button type="button" onClick={() => document.getElementById('batch-ntpn-upload').click()} className="px-4 py-2.5 bg-amber-50 dark:bg-amber-500/10 text-amber-700 dark:text-amber-400 rounded-xl text-sm font-bold hover:bg-amber-100 dark:hover:bg-amber-500/20 transition-colors flex items-center gap-2 shrink-0"><RefreshCw className="w-4 h-4" /> Sinkron NTPN Massal</button>
                      </>
                    )}

                    <button type="button" onClick={handleExportExcel} className="px-4 py-2.5 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 rounded-xl text-sm font-bold hover:bg-slate-50 dark:hover:bg-slate-700 transition-all flex items-center gap-2 hover:shadow-sm shrink-0"><Download className="w-4 h-4" /> Ekspor Excel</button>
                    
                    {(appAuth.role === 'staf' || appAuth.role === 'admin') && (
                      <button type="button" onClick={handleOpenInputModal} className="px-5 py-2.5 bg-[#2BB673] hover:bg-[#249F64] text-white rounded-xl text-sm font-bold transition-all flex items-center gap-2 shadow-md shadow-[#2BB673]/20 hover:shadow-lg hover:-translate-y-0.5 active:translate-y-0 shrink-0"><Plus className="w-4 h-4" /> Input Data</button>
                    )}
                  </div>
                </div>

                {/* Mobile Action Buttons */}
                <div className="md:hidden flex flex-wrap gap-2.5 mb-5 relative z-10">
                  {(appAuth.role === 'staf' || appAuth.role === 'admin') && (
                    <>
                      <input type="file" id="batch-input-upload-mobile" hidden multiple accept=".pdf,.jpg,.jpeg,.png" onChange={handleBatchAutoFill} />
                      <button type="button" onClick={() => document.getElementById('batch-input-upload-mobile').click()} className="flex-1 py-3 bg-indigo-50 text-indigo-700 dark:bg-indigo-500/10 dark:text-indigo-400 rounded-2xl text-xs font-bold flex items-center justify-center gap-1.5 shadow-sm active:scale-95 transition-transform"><Layers className="w-4 h-4" /> Scan Massal</button>
                      <button type="button" onClick={handleOpenInputModal} className="flex-1 py-3 bg-[#2BB673] text-white rounded-2xl text-xs font-bold flex items-center justify-center gap-1.5 shadow-md shadow-[#2BB673]/20 active:scale-95 transition-transform"><Plus className="w-4 h-4" /> Input Data</button>
                    </>
                  )}
                  {(appAuth.role === 'bendahara' || appAuth.role === 'admin') && (
                    <>
                      <input type="file" id="batch-ntpn-upload-mobile" hidden multiple accept=".pdf,.jpg,.jpeg,.png" onChange={handleBatchSyncNTPN} />
                      <button type="button" onClick={() => document.getElementById('batch-ntpn-upload-mobile').click()} className="flex-1 py-3 bg-amber-50 text-amber-700 dark:bg-amber-500/10 dark:text-amber-400 rounded-2xl text-xs font-bold flex items-center justify-center gap-1.5 shadow-sm active:scale-95 transition-transform"><RefreshCw className="w-4 h-4" /> Sinkron NTPN</button>
                    </>
                  )}
                  
                  {/* Bulk Actions Mobile untuk Semua Role */}
                  {selectedTxIds.length > 0 && (
                     <button type="button" onClick={() => { setBulkDeleteMode('selected'); setIsBulkDeleteModalOpen(true); }} className="w-full py-3 bg-rose-50 text-rose-600 dark:bg-rose-500/10 dark:text-rose-400 rounded-2xl text-xs font-bold flex items-center justify-center gap-1.5 shadow-sm border border-rose-200 dark:border-rose-500/20 active:scale-95 transition-transform">
                       <Trash2 className="w-4 h-4" /> Hapus Terpilih ({selectedTxIds.length})
                     </button>
                  )}
                  {selectedTxIds.length === 0 && (
                     <button type="button" onClick={() => { setBulkDeleteMode('month'); setMonthToDelete(filterBulan); setIsBulkDeleteModalOpen(true); }} className="flex-1 py-3 bg-slate-50 text-slate-700 dark:bg-slate-800 dark:text-slate-300 rounded-2xl text-xs font-bold flex items-center justify-center gap-1.5 shadow-sm border border-slate-200 dark:border-slate-700 active:scale-95 transition-transform">
                       <Trash2 className="w-4 h-4 text-rose-500" /> Hapus per Bulan
                     </button>
                  )}

                  <button type="button" onClick={handleExportExcel} className="flex-1 py-3 bg-white text-slate-700 dark:bg-slate-800 dark:text-slate-300 border border-slate-200 dark:border-slate-700 rounded-2xl text-xs font-bold flex items-center justify-center gap-1.5 shadow-sm active:scale-95 transition-transform"><Download className="w-4 h-4" /> Ekspor Excel</button>
                </div>

                {/* Table Container Desktop */}
                <div className="hidden md:block overflow-auto flex-1 bg-slate-50/50 dark:bg-slate-900/30 w-full min-h-0 relative z-10">
                  <table className="w-full text-left text-sm whitespace-nowrap">
                    <thead className="bg-slate-50/80 dark:bg-[#0F172A]/80 backdrop-blur-md border-b border-slate-200 dark:border-slate-800 text-[11px] font-bold tracking-widest uppercase text-slate-500 sticky top-0 z-10">
                      <tr>
                        <th className="px-4 py-4 w-12 text-center">
                          <div className="relative flex items-center justify-center">
                            <input type="checkbox" checked={selectedTxIds.length === filteredTransactions.length && filteredTransactions.length > 0} onChange={handleSelectAllTx} className="peer w-4 h-4 bg-white dark:bg-slate-800 border-2 border-slate-300 dark:border-slate-600 rounded outline-none cursor-pointer appearance-none checked:bg-rose-500 checked:border-rose-500 focus:ring-2 focus:ring-rose-500/30 transition-all" />
                            <Check className="w-3 h-3 text-white absolute pointer-events-none opacity-0 peer-checked:opacity-100 transition-opacity"/>
                          </div>
                        </th>
                        <th className="px-6 py-4 lg:px-8 pl-2">Vendor</th>
                        <th className="px-6 py-4">Pajak & Billing</th>
                        <th className="px-6 py-4 text-center">NTPN / Validasi</th>
                        <th className="px-6 py-4 text-center">Berkas File</th>
                        <th className="px-6 py-4 text-center">Lapor</th>
                        <th className="px-6 py-4 lg:px-8 text-right">Aksi</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800/50">
                      {filteredTransactions.map((tx) => (
                        <tr key={tx.id} className={`hover:bg-white dark:hover:bg-slate-800/50 transition-colors group ${selectedTxIds.includes(tx.id) ? 'bg-rose-50/30 dark:bg-rose-500/5' : ''}`}>
                          <td className="px-4 py-4 text-center">
                            <div className="relative flex items-center justify-center">
                              <input type="checkbox" checked={selectedTxIds.includes(tx.id)} onChange={() => handleSelectTx(tx.id)} className="peer w-4 h-4 bg-white dark:bg-slate-800 border-2 border-slate-300 dark:border-slate-600 rounded outline-none cursor-pointer appearance-none checked:bg-rose-500 checked:border-rose-500 focus:ring-2 focus:ring-rose-500/30 transition-all" />
                              <Check className="w-3 h-3 text-white absolute pointer-events-none opacity-0 peer-checked:opacity-100 transition-opacity"/>
                            </div>
                          </td>
                          <td className="px-6 py-4 lg:px-8 pl-2">
                            <p className="font-bold text-slate-900 dark:text-white text-base">{tx.vendor}</p>
                            {tx.uraian && <p className="text-[11px] text-slate-500 mt-1 truncate max-w-[220px] font-medium" title={tx.uraian}>{tx.uraian}</p>}
                            <p className="text-[10px] text-slate-400 mt-1 font-mono">{tx.tanggal}</p>
                          </td>
                          <td className="px-6 py-4">
                            <div className="flex items-center gap-2.5 mb-2">
                              <span className="px-2.5 py-1 bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 rounded-md text-[10px] font-bold uppercase border border-slate-200 dark:border-slate-700">{tx.jenis}</span>
                              <span className="font-black text-slate-900 dark:text-white tracking-tight">{formatRupiah(tx.nilaiPajak)}</span>
                            </div>
                            {tx.kodeBilling ? (
                              <span className="inline-flex items-center gap-1.5 px-2 py-1 rounded bg-slate-50 dark:bg-slate-900 border border-slate-100 dark:border-slate-800 text-[11px] font-mono font-bold text-slate-600 dark:text-slate-300"><Receipt className="w-3 h-3 text-slate-400"/>{tx.kodeBilling}</span>
                            ) : (
                              <span className="inline-flex items-center gap-1.5 text-[10px] text-rose-500 font-bold bg-rose-50 dark:bg-rose-500/10 px-2 py-1 rounded"><AlertTriangle className="w-3 h-3"/> No Billing</span>
                            )}
                          </td>
                          <td className="px-6 py-4 text-center">
                            {tx.setor && tx.ntpn ? (
                               <div className="flex flex-col items-center">
                                 <span className="text-xs font-mono font-black text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-500/10 px-3 py-1.5 rounded-lg border border-emerald-200/50 dark:border-emerald-500/20 shadow-sm">{tx.ntpn}</span>
                                 {(appAuth.role === 'bendahara' || appAuth.role === 'admin') && <button type="button" onClick={() => toggleStatus(tx.id, 'setor')} className="text-[10px] mt-2 text-slate-400 hover:text-rose-500 font-medium transition-colors">Batalkan Validasi</button>}
                               </div>
                            ) : (
                              <button type="button" onClick={() => toggleStatus(tx.id, 'setor')} disabled={appAuth.role !== 'bendahara' && appAuth.role !== 'admin'} className={`px-4 py-2 rounded-xl text-xs font-bold transition-all shadow-sm ${(appAuth.role === 'bendahara' || appAuth.role === 'admin') ? 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50 hover:border-slate-300 dark:bg-slate-800 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-700' : 'bg-slate-50 text-slate-400 border-transparent cursor-not-allowed dark:bg-slate-900 dark:text-slate-600'}`}>Validasi NTPN</button>
                            )}
                          </td>
                          <td className="px-6 py-4 text-center">
                            {tx.arsipUrl ? (
                              <a href={tx.arsipUrl} download={tx.arsipName} className="inline-flex items-center justify-center gap-1.5 px-3 py-2 bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-500/10 dark:hover:bg-indigo-500/20 text-indigo-600 dark:text-indigo-400 rounded-xl text-[11px] font-bold transition-all shadow-sm"><FileArchive className="w-3.5 h-3.5" /> Unduh</a>
                            ) : (<span className="inline-block text-[10px] text-slate-400 bg-slate-100 dark:bg-slate-800 px-3 py-1.5 rounded-lg font-medium">Kosong</span>)}
                          </td>
                          <td className="px-6 py-4 text-center">
                            <button type="button" onClick={() => toggleStatus(tx.id, 'lapor')} disabled={(appAuth.role !== 'bendahara' && appAuth.role !== 'admin') || !tx.setor} className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-[11px] font-bold transition-all shadow-sm ${tx.lapor ? 'bg-amber-50 text-amber-700 border border-amber-200 dark:bg-amber-500/10 dark:text-amber-400 dark:border-amber-500/20' : 'bg-white border border-slate-200 text-slate-600 dark:bg-slate-800 dark:border-slate-700 dark:text-slate-300'} ${(!tx.setor || (appAuth.role !== 'bendahara' && appAuth.role !== 'admin')) ? 'opacity-50 cursor-not-allowed shadow-none' : 'hover:-translate-y-0.5 hover:shadow-md'}`}>
                              {tx.lapor ? <CheckCircle2 className="w-3.5 h-3.5" /> : <Clock className="w-3.5 h-3.5" />} {tx.lapor ? 'Dilapor' : 'Lapor'}
                            </button>
                          </td>
                          <td className="px-6 py-4 lg:px-8 text-right">
                            <div className="flex justify-end gap-2 transition-opacity">
                              <button type="button" onClick={() => handleEditTx(tx)} className="p-2.5 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-indigo-600 hover:border-indigo-300 hover:bg-indigo-50 dark:hover:bg-indigo-500/10 dark:hover:text-indigo-400 rounded-xl transition-all shadow-sm hover:shadow-md" title="Edit Data"><Edit className="w-4 h-4" /></button>
                              <button type="button" onClick={() => setConfirmDelete({ isOpen: true, txId: tx.id })} className="p-2.5 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-rose-600 hover:border-rose-300 hover:bg-rose-50 dark:hover:bg-rose-500/10 dark:hover:text-rose-400 rounded-xl transition-all shadow-sm hover:shadow-md" title="Hapus Data"><Trash2 className="w-4 h-4" /></button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {/* Mobile Cards List */}
                <div className="md:hidden space-y-4 pb-6 relative z-10">
                   {filteredTransactions.map((tx) => (
                     <div key={tx.id} className={`bg-white dark:bg-slate-800 p-5 rounded-2xl shadow-sm border border-slate-200/60 dark:border-slate-700 flex flex-col gap-4 relative overflow-hidden ${selectedTxIds.includes(tx.id) ? 'ring-2 ring-rose-500/50 bg-rose-50/10' : ''}`}>
                        
                        <div className="absolute top-4 right-4 z-10">
                          <div className="relative flex items-center justify-center">
                            <input type="checkbox" checked={selectedTxIds.includes(tx.id)} onChange={() => handleSelectTx(tx.id)} className="peer w-5 h-5 bg-white dark:bg-slate-800 border-2 border-slate-300 dark:border-slate-600 rounded outline-none cursor-pointer appearance-none checked:bg-rose-500 checked:border-rose-500 focus:ring-2 focus:ring-rose-500/30 transition-all shadow-sm" />
                            <Check className="w-3.5 h-3.5 text-white absolute pointer-events-none opacity-0 peer-checked:opacity-100 transition-opacity"/>
                          </div>
                        </div>

                        <div className="flex justify-between items-start pr-8">
                           <div>
                             <p className="font-black text-slate-900 dark:text-white text-base leading-tight">{tx.vendor}</p>
                             <p className="text-[10px] text-slate-500 font-mono mt-1">{tx.tanggal}</p>
                             {tx.uraian && <p className="text-xs text-slate-500 mt-1.5 font-medium leading-relaxed">{tx.uraian}</p>}
                           </div>
                           {tx.arsipUrl && <a href={tx.arsipUrl} download={tx.arsipName} className="p-2.5 bg-indigo-50 text-indigo-600 dark:bg-indigo-500/10 dark:text-indigo-400 rounded-xl shadow-sm"><Download className="w-4 h-4"/></a>}
                        </div>
                        <div className="flex items-center gap-3 bg-slate-50 dark:bg-slate-900/50 p-3 rounded-xl border border-slate-100 dark:border-slate-700/50">
                          <span className="px-2.5 py-1 bg-white dark:bg-slate-800 rounded-lg text-[10px] font-bold border border-slate-200 dark:border-slate-600 shadow-sm">{tx.jenis}</span>
                          <span className="font-black text-lg text-slate-900 dark:text-white">{formatRupiah(tx.nilaiPajak)}</span>
                        </div>
                        <div className="flex justify-between items-center mt-2 pt-4 border-t border-slate-100 dark:border-slate-700">
                           <div className="flex flex-col">
                             <span className={`text-[10px] font-bold ${tx.setor ? 'text-emerald-500' : 'text-rose-500'}`}>{tx.setor ? '✅ DISETOR' : '❌ BELUM SETOR'}</span>
                             {tx.ntpn && <span className="font-mono font-bold text-xs text-slate-700 dark:text-slate-300 mt-1">{tx.ntpn}</span>}
                           </div>
                           <div className="flex gap-2">
                             {!tx.setor && (appAuth.role === 'bendahara' || appAuth.role === 'admin') && (
                               <button type="button" onClick={() => toggleStatus(tx.id, 'setor')} className="px-4 py-2 bg-slate-900 dark:bg-white dark:text-slate-900 text-white rounded-xl text-xs font-bold shadow-sm active:scale-95 transition-transform">Validasi</button>
                             )}
                             {tx.setor && (appAuth.role === 'bendahara' || appAuth.role === 'admin') && (
                               <button type="button" onClick={() => toggleStatus(tx.id, 'lapor')} className={`px-4 py-2 rounded-xl text-xs font-bold shadow-sm active:scale-95 transition-transform border ${tx.lapor ? 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-500/10 dark:text-amber-400' : 'bg-white text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-200 dark:border-slate-700'}`}>{tx.lapor ? 'Dilapor' : 'Lapor'}</button>
                             )}
                             <button type="button" onClick={() => handleEditTx(tx)} className="p-2 bg-slate-50 dark:bg-slate-900 text-slate-500 rounded-xl border border-slate-200 dark:border-slate-700 shadow-sm active:scale-95 transition-transform"><Edit className="w-4 h-4" /></button>
                             <button type="button" onClick={() => setConfirmDelete({ isOpen: true, txId: tx.id })} className="p-2 bg-slate-50 dark:bg-slate-900 text-slate-500 rounded-xl border border-slate-200 dark:border-slate-700 shadow-sm active:scale-95 transition-transform"><Trash2 className="w-4 h-4" /></button>
                           </div>
                        </div>
                     </div>
                   ))}
                   {filteredTransactions.length === 0 && (
                     <div className="text-center p-12 bg-white dark:bg-slate-800 rounded-3xl border border-slate-200 border-dashed dark:border-slate-700 text-slate-400 font-medium flex flex-col items-center gap-3">
                       <FileArchive className="w-10 h-10 opacity-20"/>
                       Tidak ada transaksi ditemukan.
                     </div>
                   )}
                </div>
              </div>
            )}

            {/* VIEWS LAIN (DASHBOARD) */}
            {activeMenu === 'dashboard' && (
              <div className="space-y-6 md:space-y-8 animate-in fade-in slide-in-from-bottom-4 duration-700 ease-out max-w-6xl mx-auto">
                <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center bg-white/60 dark:bg-slate-800/60 backdrop-blur-md p-5 rounded-3xl border border-slate-200/60 dark:border-slate-700 shadow-sm gap-4">
                   <div>
                      <p className="text-base font-black text-slate-900 dark:text-white">Statistik Periode</p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 font-medium">Pilih bulan untuk melihat ringkasan kinerja perpajakan.</p>
                   </div>
                   <div className="relative flex items-center w-full sm:w-auto">
                      <div className="absolute left-4 text-slate-400 pointer-events-none"><Calendar className="w-4 h-4" /></div>
                      <input type="month" value={filterBulan} onChange={(e) => setFilterBulan(e.target.value)} className="w-full pl-11 pr-10 py-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 rounded-2xl text-sm font-bold focus:ring-4 focus:ring-[#2BB673]/10 focus:border-[#2BB673] outline-none transition-all shadow-sm" />
                      {filterBulan && (
                        <button type="button" onClick={() => setFilterBulan('')} className="absolute right-3 p-1.5 rounded-full text-slate-400 hover:text-rose-500 hover:bg-rose-50 transition-colors bg-slate-50 dark:bg-slate-800"><X className="w-3.5 h-3.5" /></button>
                      )}
                    </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5 md:gap-6">
                  {/* Total Potensi Pajak */}
                  <div className="bg-gradient-to-br from-slate-900 to-slate-800 dark:from-slate-800 dark:to-slate-900 rounded-[2rem] p-7 shadow-2xl shadow-slate-900/20 dark:shadow-none flex flex-col justify-between relative overflow-hidden group border border-slate-800">
                    <div className="absolute top-0 right-0 p-6 opacity-10 transform group-hover:scale-110 transition-transform duration-700"><Calculator className="w-32 h-32 text-white" /></div>
                    <div className="absolute -bottom-10 -right-10 w-40 h-40 bg-[#2BB673] rounded-full blur-3xl opacity-20"></div>
                    <div className="relative z-10">
                      <div className="w-12 h-12 bg-white/10 backdrop-blur-md rounded-2xl flex items-center justify-center text-white mb-6 border border-white/10"><Calculator className="w-6 h-6" /></div>
                      <p className="text-slate-400 text-[11px] font-bold uppercase tracking-widest mb-1.5">Total Potensi Pajak</p>
                      <p className="text-3xl md:text-4xl font-black text-white tracking-tight">{formatRupiah(stats.totalPajak)}</p>
                    </div>
                  </div>

                  {/* Menunggu Disetor */}
                  <div className="bg-white dark:bg-slate-800 rounded-[2rem] p-7 shadow-[0_8px_30px_rgb(0,0,0,0.04)] border border-slate-200/60 dark:border-slate-700 flex flex-col justify-between relative overflow-hidden group hover:shadow-[0_8px_30px_rgb(0,0,0,0.08)] transition-all hover:-translate-y-1">
                    <div className="absolute top-0 right-0 p-6 opacity-[0.03] transform group-hover:scale-110 group-hover:opacity-[0.05] transition-all duration-700 text-rose-500"><AlertTriangle className="w-32 h-32" /></div>
                    <div className="relative z-10">
                      <div className="w-12 h-12 bg-rose-50 dark:bg-rose-500/10 rounded-2xl flex items-center justify-center text-rose-500 mb-6 border border-rose-100 dark:border-rose-500/20"><AlertTriangle className="w-6 h-6" /></div>
                      <p className="text-slate-500 dark:text-slate-400 text-[11px] font-bold uppercase tracking-widest mb-1.5">Menunggu Disetor</p>
                      <div className="flex items-baseline gap-2.5">
                        <p className="text-3xl md:text-4xl font-black text-slate-900 dark:text-white tracking-tight">{stats.belumSetor}</p>
                        <p className="text-xs text-rose-600 dark:text-rose-400 font-bold bg-rose-50 dark:bg-rose-500/10 px-2.5 py-1 rounded-lg border border-rose-100 dark:border-rose-500/20">Berkas</p>
                      </div>
                    </div>
                  </div>

                  {/* Menunggu Dilapor */}
                  <div className="bg-white dark:bg-slate-800 rounded-[2rem] p-7 shadow-[0_8px_30px_rgb(0,0,0,0.04)] border border-slate-200/60 dark:border-slate-700 flex flex-col justify-between relative overflow-hidden group hover:shadow-[0_8px_30px_rgb(0,0,0,0.08)] transition-all hover:-translate-y-1 sm:col-span-2 lg:col-span-1">
                    <div className="absolute top-0 right-0 p-6 opacity-[0.03] transform group-hover:scale-110 group-hover:opacity-[0.05] transition-all duration-700 text-amber-500"><Clock className="w-32 h-32" /></div>
                    <div className="relative z-10">
                      <div className="w-12 h-12 bg-amber-50 dark:bg-amber-500/10 rounded-2xl flex items-center justify-center text-amber-500 mb-6 border border-amber-100 dark:border-amber-500/20"><Clock className="w-6 h-6" /></div>
                      <p className="text-slate-500 dark:text-slate-400 text-[11px] font-bold uppercase tracking-widest mb-1.5">Menunggu Dilapor</p>
                      <div className="flex items-baseline gap-2.5">
                        <p className="text-3xl md:text-4xl font-black text-slate-900 dark:text-white tracking-tight">{stats.belumLapor}</p>
                        <p className="text-xs text-amber-600 dark:text-amber-400 font-bold bg-amber-50 dark:bg-amber-500/10 px-2.5 py-1 rounded-lg border border-amber-100 dark:border-amber-500/20">Berkas</p>
                      </div>
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 md:gap-6">
                  {/* Warning Box */}
                  <div className="lg:col-span-1 bg-white dark:bg-slate-800 rounded-[2rem] shadow-sm border border-slate-200/60 dark:border-slate-700 p-6 md:p-8 flex flex-col">
                    <h3 className="text-sm font-black text-slate-900 dark:text-white uppercase tracking-wider mb-6 flex items-center gap-2.5"><div className="p-1.5 bg-rose-50 dark:bg-rose-500/10 rounded-lg text-rose-500"><Bell className="w-4 h-4" /></div> Peringatan Jatuh Tempo</h3>
                    <div className="space-y-3.5 flex-1 overflow-y-auto pr-2">
                      {overdueTransactions.map(t => (
                        <div key={t.id} className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 shadow-sm flex items-start gap-3.5 relative overflow-hidden group">
                          <div className="absolute left-0 top-0 bottom-0 w-1 bg-rose-500"></div>
                          <AlertTriangle className="w-5 h-5 text-rose-500 mt-0.5 shrink-0" />
                          <div>
                            <p className="text-sm font-bold text-slate-800 dark:text-slate-200 leading-tight group-hover:text-[#2BB673] transition-colors">{t.vendor}</p>
                            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1.5 font-medium">Nilai: <span className="font-bold text-rose-600 dark:text-rose-400">{formatRupiah(t.nilaiPajak)}</span> ({t.jenis})</p>
                          </div>
                        </div>
                      ))}
                      {overdueTransactions.length === 0 && (
                        <div className="flex flex-col items-center justify-center py-10 h-full text-center">
                          <div className="w-16 h-16 bg-emerald-50 dark:bg-emerald-500/10 rounded-full flex items-center justify-center mb-4 shadow-inner border border-emerald-100 dark:border-emerald-500/20"><CheckCircle2 className="w-8 h-8 text-[#2BB673]" /></div>
                          <p className="font-black text-slate-800 dark:text-slate-200 text-lg">Status Aman</p>
                          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1 font-medium">Seluruh kewajiban telah diselesaikan.</p>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Chart Box */}
                  <div className="lg:col-span-2 bg-white dark:bg-slate-800 rounded-[2rem] shadow-sm border border-slate-200/60 dark:border-slate-700 p-6 md:p-8 flex flex-col min-h-[350px]">
                    <div className="mb-8">
                       <h3 className="text-sm font-black text-slate-900 dark:text-white uppercase tracking-wider flex items-center gap-2.5"><div className="p-1.5 bg-indigo-50 dark:bg-indigo-500/10 rounded-lg text-indigo-500"><FileArchive className="w-4 h-4" /></div> Sebaran Jenis Pajak</h3>
                       <p className="text-xs text-slate-500 dark:text-slate-400 mt-2 font-medium">Persentase proporsi nominal setiap jenis pajak terhadap total keseluruhan pajak pada periode berjalan.</p>
                    </div>
                    <div className="flex-1 flex items-end gap-3 sm:gap-6 h-48 mt-auto border-b-2 border-slate-100 dark:border-slate-700 pb-3 relative">
                      {/* Grid lines background */}
                      <div className="absolute inset-0 flex flex-col justify-between border-b border-transparent pointer-events-none pb-3">
                         <div className="w-full border-t border-slate-100 dark:border-slate-700/50 opacity-50"></div>
                         <div className="w-full border-t border-slate-100 dark:border-slate-700/50 opacity-50"></div>
                         <div className="w-full border-t border-slate-100 dark:border-slate-700/50 opacity-50"></div>
                      </div>
                      
                      {chartData.map((item) => (
                        <div key={item.label} className="flex-1 flex flex-col items-center gap-3 group relative z-10 h-full">
                          <div className="w-full relative rounded-t-xl bg-slate-50/50 dark:bg-slate-900/50 h-full flex items-end overflow-visible">
                            <div className={`w-full rounded-t-xl transition-all duration-1000 ease-out bg-gradient-to-t ${item.color} group-hover:opacity-90 shadow-lg relative`} style={{ height: `${item.value}%` }}>
                              <div className="absolute -top-10 left-1/2 -translate-x-1/2 text-xs font-black text-slate-700 dark:text-white opacity-0 group-hover:opacity-100 transition-all duration-300 bg-white dark:bg-slate-700 px-3 py-1.5 rounded-lg shadow-xl border border-slate-200 dark:border-slate-600 transform scale-90 group-hover:scale-100">{item.value}%</div>
                            </div>
                          </div>
                          <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-widest">{item.label}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            )}
            
            {/* VIEWS LAIN (PANDUAN / BUKU PINTAR) */}
            {activeMenu === 'panduan' && (
              <div className="space-y-6 md:space-y-8 animate-in fade-in slide-in-from-bottom-4 duration-500 max-w-5xl mx-auto">
                <div className="bg-gradient-to-br from-[#0A1628] to-[#162C4E] rounded-[2rem] p-8 md:p-10 text-white shadow-2xl shadow-slate-900/20 relative overflow-hidden border border-slate-800">
                  <div className="absolute top-0 right-0 w-[400px] h-[400px] bg-[#2BB673]/20 rounded-full blur-[100px] -translate-y-1/2 translate-x-1/3"></div>
                  <BookOpen className="absolute right-[-20px] top-[-20px] w-56 h-56 text-white opacity-5 pointer-events-none transform -rotate-12" />
                  
                  <div className="relative z-10 flex flex-col items-start">
                    <div className="p-3 bg-white/10 backdrop-blur-md rounded-2xl border border-white/10 mb-5"><BookOpen className="w-6 h-6 text-[#2BB673]" /></div>
                    <h2 className="text-2xl md:text-4xl font-black mb-3 tracking-tight">Buku Pintar Pajak</h2>
                    <p className="text-slate-300 text-sm md:text-base max-w-2xl font-medium leading-relaxed">Panduan regulasi perpajakan belanja bendahara pemerintah RSUD LEBONG berdasarkan dasar hukum terkini.</p>
                  </div>
                </div>

                <div className="bg-white dark:bg-slate-800 border border-slate-200/60 dark:border-slate-700 rounded-[2rem] p-6 md:p-8 shadow-sm mt-6">
                  <h3 className="text-xl font-black text-slate-900 dark:text-white mb-6 flex items-center gap-3">
                    <div className="p-2 bg-emerald-50 dark:bg-emerald-500/10 rounded-xl text-emerald-500"><Calculator className="w-5 h-5" /></div> Perumusan Perhitungan PPN & PPh 23
                  </h3>
                  
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 md:gap-8">
                    {/* PPN Section */}
                    <div className="space-y-5">
                      <div className="bg-slate-50 dark:bg-slate-900/50 p-5 rounded-2xl border border-slate-100 dark:border-slate-800 group hover:border-[#2BB673]/50 transition-colors">
                        <h4 className="text-sm font-black text-slate-800 dark:text-white mb-3 flex items-center gap-2">
                          <CheckCircle2 className="w-5 h-5 text-[#2BB673]" /> 1. Harga BELUM Termasuk PPN (DPP diketahui)
                        </h4>
                        <div className="text-xs text-slate-600 dark:text-slate-300 font-mono bg-white dark:bg-slate-800 p-4 rounded-xl shadow-sm border border-slate-100 dark:border-slate-700 space-y-2 leading-relaxed">
                           <p>PPN = 11% × Harga (DPP)</p>
                           <p className="font-bold text-slate-900 dark:text-white">Total Bayar = Harga + PPN</p>
                        </div>
                        <div className="mt-3 inline-flex px-3 py-1.5 bg-emerald-50 dark:bg-emerald-500/10 rounded-lg border border-emerald-100 dark:border-emerald-500/20">
                          <p className="text-[11px] text-emerald-700 dark:text-emerald-400 font-bold">🎯 Rumus Cepat: Harga belum PPN → kali 0,11</p>
                        </div>
                      </div>

                      <div className="bg-slate-50 dark:bg-slate-900/50 p-5 rounded-2xl border border-slate-100 dark:border-slate-800 group hover:border-[#2BB673]/50 transition-colors">
                        <h4 className="text-sm font-black text-slate-800 dark:text-white mb-3 flex items-center gap-2">
                          <CheckCircle2 className="w-5 h-5 text-[#2BB673]" /> 2. Harga SUDAH Termasuk PPN (Bruto diketahui)
                        </h4>
                        <div className="text-xs text-slate-600 dark:text-slate-300 font-mono bg-white dark:bg-slate-800 p-4 rounded-xl shadow-sm border border-slate-100 dark:border-slate-700 space-y-2 leading-relaxed">
                           <p>DPP = 100/111 × HargaTermasukPPN</p>
                           <p className="font-bold text-slate-900 dark:text-white">PPN = HargaTermasukPPN - DPP</p>
                        </div>
                        <div className="mt-3 inline-flex px-3 py-1.5 bg-emerald-50 dark:bg-emerald-500/10 rounded-lg border border-emerald-100 dark:border-emerald-500/20">
                          <p className="text-[11px] text-emerald-700 dark:text-emerald-400 font-bold">🎯 Rumus Cepat: Harga sudah PPN → kali 11/111</p>
                        </div>
                      </div>
                    </div>

                    {/* PPh 23 Section */}
                    <div className="bg-indigo-50/50 dark:bg-indigo-900/10 p-6 rounded-2xl border border-indigo-100 dark:border-indigo-800/30 flex flex-col">
                        <h4 className="text-base font-black text-indigo-900 dark:text-indigo-400 mb-4 flex items-center gap-2">
                          <Receipt className="w-5 h-5 text-indigo-500" /> Prinsip Jasa Dikenai PPh 23
                        </h4>
                        <ul className="space-y-3 text-sm text-indigo-900/80 dark:text-indigo-200/80 leading-relaxed font-medium">
                          <li className="flex gap-3 items-start"><span className="font-black text-indigo-500">1.</span> <span><strong>Bruto Invoice</strong> = Jumlah jasa (DPP) + PPN (jika ada).</span></li>
                          <li className="flex gap-3 items-start"><span className="font-black text-indigo-500">2.</span> <span><strong>Pemotongan:</strong> PPh 23 bukan bagian dari yang dibayar penjual, tapi <strong>dipotong</strong> oleh pihak pemotong (klien) sebelum membayar.</span></li>
                          <li className="flex gap-3 items-start"><span className="font-black text-indigo-500">3.</span> <span><strong>Kesimpulan:</strong> Nilai PPh 23 tidak dimasukkan ke jumlah bruto invoice, melainkan dikurangkan dari jumlah yang dibayarkan ke klien.</span></li>
                        </ul>
                        
                        <div className="mt-auto pt-6">
                          <div className="p-5 bg-white dark:bg-slate-800 rounded-xl shadow-sm border border-indigo-100 dark:border-indigo-800/50 relative overflow-hidden">
                            <div className="absolute top-0 left-0 w-1 h-full bg-indigo-500"></div>
                            <p className="text-xs font-black text-indigo-500 uppercase tracking-widest mb-3">Contoh Numerik Invoice:</p>
                            <div className="space-y-2 text-xs font-mono text-slate-700 dark:text-slate-300">
                              <p>Subtotal jasa : 1.500.000</p>
                              <p>PPN 11%       : 165.000</p>
                              <p className="font-bold border-t border-slate-100 dark:border-slate-700 pt-2 mt-2">Total Bruto   : 1.665.000</p>
                              <p className="font-bold text-rose-500">PPh 23 (2%)   : -30.000 <span className="font-sans font-medium text-[10px] text-slate-400">(dipotong klien)</span></p>
                              <div className="bg-indigo-50 dark:bg-indigo-500/10 p-2.5 rounded-lg border border-indigo-100 dark:border-indigo-500/20 mt-3">
                                 <p className="font-black text-sm text-indigo-700 dark:text-indigo-400">Total Dibayar : 1.635.000</p>
                              </div>
                            </div>
                          </div>
                        </div>
                    </div>
                  </div>
                </div>

                <div className="bg-amber-50 dark:bg-amber-500/10 border border-amber-200/50 dark:border-amber-500/20 rounded-[2rem] p-6 md:p-8 flex flex-col md:flex-row items-start md:items-center gap-6 shadow-sm">
                  <div className="bg-white dark:bg-amber-900/50 p-4 rounded-2xl text-amber-500 shadow-sm border border-amber-100 dark:border-amber-800/50 shrink-0"><AlertTriangle className="w-8 h-8" /></div>
                  <div>
                    <h3 className="text-lg font-black text-amber-900 dark:text-amber-400 mb-2">Pengecualian Pemungutan (PMK 59/2022)</h3>
                    <p className="text-amber-800 dark:text-amber-200/80 font-medium text-sm leading-relaxed mb-4">Bendahara <strong>TIDAK MEMUNGUT PPN & PPh Pasal 22</strong> apabila:</p>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div className="bg-white/60 dark:bg-slate-900/50 p-3 rounded-xl border border-amber-100/50 dark:border-amber-900/50 text-sm font-bold text-amber-900 dark:text-amber-300 flex items-center gap-2 shadow-sm"><Check className="w-4 h-4 text-amber-500"/> Di bawah Rp 2 Juta</div>
                      <div className="bg-white/60 dark:bg-slate-900/50 p-3 rounded-xl border border-amber-100/50 dark:border-amber-900/50 text-sm font-bold text-amber-900 dark:text-amber-300 flex items-center gap-2 shadow-sm"><Check className="w-4 h-4 text-amber-500"/> Pembayaran via KKPD</div>
                      <div className="bg-white/60 dark:bg-slate-900/50 p-3 rounded-xl border border-amber-100/50 dark:border-amber-900/50 text-sm font-bold text-amber-900 dark:text-amber-300 flex items-center gap-2 shadow-sm"><Check className="w-4 h-4 text-amber-500"/> Pengadaan e-Katalog</div>
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-5 md:gap-6">
                  {/* Category Cards */}
                  {[
                    { title: 'PPN', color: 'bg-[#0B1E3F] dark:bg-indigo-500', rules: ['Belanja barang/jasa di atas Rp 2 Juta'] },
                    { title: 'PPh 21', color: 'bg-slate-400', badge: 'Orang Pribadi', rules: ['Contoh: Jasa tukang, honor, jaspel.', 'Objek: Pekerjaan, jasa, kegiatan orang pribadi.'] },
                    { title: 'PPh 22', color: 'bg-slate-300 dark:bg-slate-600', rules: ['Contoh: Obat, furniture, makan minum.', 'Objek: Pembelian barang dari belanja daerah.'] },
                    { title: 'PPh 23', color: 'bg-blue-600 dark:bg-blue-500', badge: 'Badan Usaha', rules: ['Contoh: Pemeliharaan, sewa, maklon.', 'Objek: Sewa & jasa, dividen, bunga, royalti.'] },
                    { title: 'PPh Final (Psl 4 Ayat 2)', color: 'bg-[#2BB673]', colSpan: true, rules: ['Contoh: Pengerjaan fisik / Konstruksi bangunan.'] }
                  ].map((cat) => (
                    <div key={cat.title} className={`bg-white dark:bg-slate-800 border border-slate-200/60 dark:border-slate-700 rounded-[2rem] p-7 shadow-sm relative overflow-hidden group hover:shadow-md transition-shadow ${cat.colSpan ? 'md:col-span-2' : ''}`}>
                      {cat.badge && <div className="absolute top-5 right-5 bg-slate-100 dark:bg-slate-900 text-slate-500 dark:text-slate-400 text-[10px] font-black px-3 py-1.5 rounded-lg uppercase tracking-wider border border-slate-200 dark:border-slate-700">{cat.badge}</div>}
                      <h3 className="text-xl font-black text-slate-900 dark:text-white mb-5 flex items-center gap-3">
                        <div className={`w-3 h-3 rounded-full ${cat.color} ring-4 ring-${cat.color.split('-')[1]}/20`}></div> {cat.title}
                      </h3>
                      <ul className="space-y-3 text-sm text-slate-600 dark:text-slate-300 font-medium pr-16">
                        {cat.rules.map((rule, idx) => (
                          <li key={idx} className="flex items-start gap-2.5">
                            <CheckCircle2 className="w-5 h-5 text-[#2BB673] shrink-0" /> <span className="leading-relaxed">{rule}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* VIEWS LAIN (PENGATURAN / ADMIN) */}
            {activeMenu === 'pengaturan' && appAuth.role === 'admin' && (
              <div className="space-y-6 md:space-y-8 animate-in fade-in slide-in-from-bottom-4 duration-500 max-w-6xl mx-auto">
                <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center bg-white dark:bg-slate-800 p-6 md:p-8 rounded-[2rem] border border-slate-200/60 dark:border-slate-700 shadow-sm gap-4 relative overflow-hidden">
                  <div className="absolute right-0 top-0 w-64 h-64 bg-indigo-500/5 rounded-full blur-3xl pointer-events-none"></div>
                  <div className="relative z-10">
                    <h3 className="text-xl font-black text-slate-900 dark:text-white">Manajemen Akun Pengguna</h3>
                    <p className="text-sm text-slate-500 dark:text-slate-400 font-medium mt-1">Tambah, perbarui, atau hapus akses sistem.</p>
                  </div>
                  <button type="button" onClick={() => { setUserFormData({ id: null, name: '', username: '', password: '', role: 'staf' }); setIsUserModalOpen(true); }} className="px-6 py-3 bg-[#2BB673] hover:bg-[#249F64] text-white rounded-xl text-sm font-bold shadow-md shadow-[#2BB673]/20 flex items-center gap-2.5 hover:-translate-y-0.5 transition-all w-full sm:w-auto justify-center"><UserPlus className="w-5 h-5" /> <span>Tambah Pengguna</span></button>
                </div>

                <div className="bg-white dark:bg-slate-800 rounded-[2rem] shadow-sm border border-slate-200/60 dark:border-slate-700 overflow-hidden">
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-sm whitespace-nowrap">
                      <thead className="bg-slate-50/80 dark:bg-slate-900/50 backdrop-blur-md border-b border-slate-200 dark:border-slate-700 text-[11px] font-bold tracking-widest uppercase text-slate-500">
                        <tr>
                          <th className="px-6 py-5 lg:px-8">Informasi Pengguna</th>
                          <th className="px-6 py-5">Keamanan</th>
                          <th className="px-6 py-5 text-center">Tingkat Akses</th>
                          <th className="px-6 py-5 lg:px-8 text-right">Aksi</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-700/50">
                        {users.map(u => (
                          <tr key={u.id || u.username} className="hover:bg-slate-50/50 dark:hover:bg-slate-800/50 transition-colors">
                            <td className="px-6 py-4 lg:px-8">
                               <div className="flex items-center gap-3">
                                  <div className="w-10 h-10 rounded-full bg-slate-100 dark:bg-slate-700 flex items-center justify-center text-slate-500 dark:text-slate-300 font-bold border border-slate-200 dark:border-slate-600"><User className="w-5 h-5"/></div>
                                  <div>
                                     <p className="font-bold text-slate-900 dark:text-white text-base">{u.name}</p>
                                     <p className="text-xs text-slate-500 font-mono mt-0.5">@{u.username}</p>
                                  </div>
                               </div>
                            </td>
                            <td className="px-6 py-4 font-mono text-slate-400 text-xs">
                               <div className="flex items-center gap-1.5 px-2 py-1 bg-slate-50 dark:bg-slate-900 rounded-md border border-slate-100 dark:border-slate-800 w-max"><Lock className="w-3 h-3"/>{u.password.substring(0, 15)}...</div>
                            </td>
                            <td className="px-6 py-4 text-center">
                              <span className={`px-3 py-1.5 rounded-lg text-[10px] font-black uppercase tracking-wider border shadow-sm ${u.role === 'admin' ? 'bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-500/10 dark:text-indigo-400 dark:border-indigo-500/20' : u.role === 'bendahara' ? 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-500/10 dark:text-amber-400 dark:border-amber-500/20' : 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-500/10 dark:text-emerald-400 dark:border-emerald-500/20'}`}>{u.role}</span>
                            </td>
                            <td className="px-6 py-4 lg:px-8 text-right">
                              <div className="flex justify-end gap-2">
                                <button type="button" onClick={() => handleEditUser(u)} className="p-2.5 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-indigo-600 hover:border-indigo-300 rounded-xl transition-all shadow-sm hover:shadow-md"><Edit className="w-4 h-4" /></button>
                                {u.role !== 'admin' && (<button type="button" onClick={() => setConfirmDeleteUser({ isOpen: true, userId: u.id })} className="p-2.5 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-rose-600 hover:border-rose-300 rounded-xl transition-all shadow-sm hover:shadow-md"><Trash2 className="w-4 h-4" /></button>)}
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            )}
          </div>
        </main>

        {/* --- BOTTOM NAVIGATION BAR (KHUSUS MOBILE) --- */}
        {appAuth.isAuthenticated && (
          <nav className="md:hidden fixed bottom-5 left-4 right-4 bg-white/95 dark:bg-slate-900/95 backdrop-blur-2xl border border-slate-200/60 dark:border-slate-800 flex justify-around items-center px-2 py-2.5 rounded-[2rem] z-[60] shadow-[0_20px_50px_-10px_rgba(0,0,0,0.2)] dark:shadow-[0_20px_50px_-10px_rgba(0,0,0,0.7)] transition-all pointer-events-auto">
            <button type="button" onClick={() => setActiveMenu('dashboard')} className={`flex flex-col items-center justify-center w-[4.5rem] h-12 rounded-2xl transition-all duration-300 ${activeMenu === 'dashboard' ? 'bg-blue-50 dark:bg-blue-500/10 text-blue-600 dark:text-blue-400 transform -translate-y-2 shadow-lg shadow-blue-500/20 border border-blue-200/50 dark:border-blue-500/30' : 'text-slate-400 hover:text-blue-500'}`}>
              <LayoutDashboard className="w-5 h-5 mb-1" />
              <span className="text-[8px] font-bold tracking-wider">Beranda</span>
            </button>
            <button type="button" onClick={() => setActiveMenu('transaksi')} className={`flex flex-col items-center justify-center w-[4.5rem] h-12 rounded-2xl relative transition-all duration-300 ${activeMenu === 'transaksi' ? 'bg-emerald-50 dark:bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 transform -translate-y-2 shadow-lg shadow-emerald-500/20 border border-emerald-200/50 dark:border-emerald-500/30' : 'text-slate-400 hover:text-emerald-500'}`}>
               <FileArchive className="w-5 h-5 mb-1" />
               <span className="text-[8px] font-bold tracking-wider">Arsip</span>
               {stats.belumSetor > 0 && <span className="absolute -top-1 right-2 w-3.5 h-3.5 bg-rose-500 rounded-full border-2 border-white dark:border-slate-900 animate-pulse"></span>}
            </button>
            <button type="button" onClick={() => setActiveMenu('panduan')} className={`flex flex-col items-center justify-center w-[4.5rem] h-12 rounded-2xl transition-all duration-300 ${activeMenu === 'panduan' ? 'bg-purple-50 dark:bg-purple-500/10 text-purple-600 dark:text-purple-400 transform -translate-y-2 shadow-lg shadow-purple-500/20 border border-purple-200/50 dark:border-purple-500/30' : 'text-slate-400 hover:text-purple-500'}`}>
              <BookOpen className="w-5 h-5 mb-1" />
              <span className="text-[8px] font-bold tracking-wider">Panduan</span>
            </button>
            {appAuth.role === 'admin' && (
              <button type="button" onClick={() => setActiveMenu('pengaturan')} className={`flex flex-col items-center justify-center w-[4.5rem] h-12 rounded-2xl transition-all duration-300 ${activeMenu === 'pengaturan' ? 'bg-amber-50 dark:bg-amber-500/10 text-amber-600 dark:text-amber-400 transform -translate-y-2 shadow-lg shadow-amber-500/20 border border-amber-200/50 dark:border-amber-500/30' : 'text-slate-400 hover:text-amber-500'}`}>
                <Settings className="w-5 h-5 mb-1" />
                <span className="text-[8px] font-bold tracking-wider">Sistem</span>
              </button>
            )}
            <button type="button" onClick={() => setIsLogoutModalOpen(true)} className="flex flex-col items-center justify-center w-[4.5rem] h-12 rounded-2xl text-slate-400 hover:text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-500/10 transition-all duration-300">
              <LogOut className="w-5 h-5 mb-1" />
              <span className="text-[8px] font-bold tracking-wider">Keluar</span>
            </button>
          </nav>
        )}
      </div>
      
      {/* =========================================================
          MODALS / POPUP
          ========================================================= */}
          
      {/* --- MODAL KONFIRMASI LOGOUT --- */}
      {isLogoutModalOpen && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-[9999] flex items-end md:items-center justify-center md:p-4 animate-in fade-in duration-200">
          <div className="bg-white dark:bg-slate-900 w-full md:max-w-sm rounded-t-[2rem] md:rounded-[2rem] p-8 dark:border dark:border-slate-800 text-center shadow-2xl relative overflow-hidden">
            <div className="absolute top-0 right-0 w-32 h-32 bg-rose-500/10 rounded-full blur-3xl pointer-events-none"></div>
            <div className="w-16 h-16 bg-rose-50 dark:bg-rose-500/10 rounded-full flex items-center justify-center mx-auto mb-5 border border-rose-100 dark:border-rose-500/20"><LogOut className="w-8 h-8 text-rose-500" /></div>
            <h3 className="font-black text-slate-900 dark:text-white text-xl mb-2">Keluar dari Aplikasi?</h3>
            <p className="text-sm text-slate-500 dark:text-slate-400 mb-8 font-medium leading-relaxed">Anda harus memasukkan ID dan Kata Sandi kembali untuk masuk ke sistem.</p>
            <div className="flex gap-3 flex-col-reverse sm:flex-row">
              <button type="button" onClick={() => setIsLogoutModalOpen(false)} className="w-full py-3.5 font-bold border border-slate-200 rounded-xl text-slate-600 dark:text-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors">Batal</button>
              <button type="button" onClick={executeLogout} className="w-full py-3.5 font-bold bg-rose-500 hover:bg-rose-600 text-white rounded-xl shadow-lg shadow-rose-500/20 flex justify-center items-center gap-2 transition-transform active:scale-95">Ya, Keluar</button>
            </div>
          </div>
        </div>
      )}

      {/* --- MODAL KONFIRMASI HAPUS MASSAL (ADMIN) --- */}
      {isBulkDeleteModalOpen && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-[9999] flex items-end md:items-center justify-center md:p-4 animate-in fade-in duration-200">
          <div className="bg-white dark:bg-slate-900 w-full md:max-w-sm rounded-t-[2rem] md:rounded-[2rem] p-8 dark:border dark:border-slate-800 text-center shadow-2xl">
            <div className="w-16 h-16 bg-rose-50 dark:bg-rose-500/10 rounded-full flex items-center justify-center mx-auto mb-5 border border-rose-100 dark:border-rose-500/20"><AlertTriangle className="w-8 h-8 text-rose-500" /></div>
            <h3 className="font-black text-slate-900 dark:text-white text-xl mb-2">Hapus Data Massal?</h3>
            {bulkDeleteMode === 'selected' ? (
              <p className="text-sm text-slate-500 dark:text-slate-400 mb-8 font-medium leading-relaxed">Anda akan menghapus <strong className="text-rose-500">{selectedTxIds.length} data</strong> yang telah dipilih secara permanen.</p>
            ) : (
              <div className="mb-8">
                <p className="text-sm text-slate-500 dark:text-slate-400 mb-4 font-medium leading-relaxed">
                  Silakan pilih bulan untuk menghapus <strong className="text-rose-500">SELURUH data</strong> pada bulan tersebut. Tindakan ini tidak dapat dibatalkan!
                </p>
                <input 
                  type="month" 
                  value={monthToDelete} 
                  onChange={(e) => setMonthToDelete(e.target.value)} 
                  className="w-full px-4 py-3 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white font-bold outline-none focus:ring-2 focus:ring-rose-500/50 transition-all text-center"
                />
              </div>
            )}
            <div className="flex gap-3 flex-col-reverse sm:flex-row">
              <button type="button" onClick={() => setIsBulkDeleteModalOpen(false)} disabled={isLoading} className="w-full py-3.5 font-bold border border-slate-200 rounded-xl text-slate-600 dark:text-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors">Batal</button>
              <button type="button" onClick={executeBulkDelete} disabled={isLoading} className="w-full py-3.5 font-bold bg-rose-500 hover:bg-rose-600 text-white rounded-xl shadow-lg shadow-rose-500/20 flex justify-center items-center gap-2 transition-transform active:scale-95 disabled:opacity-50">
                {isLoading ? <Loader2 className="w-4 h-4 animate-spin"/> : <Trash2 className="w-4 h-4" />} Hapus
              </button>
            </div>
          </div>
        </div>
      )}

      {/* --- MODAL INPUT PAJAK (DENGAN NTPN) --- */}
      {isModalOpen && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-[9999] flex items-end md:items-center justify-center md:p-4 animate-in fade-in duration-300">
          <div className="bg-white dark:bg-slate-900 w-full md:max-w-3xl md:rounded-[2rem] rounded-t-[2rem] shadow-2xl overflow-hidden flex flex-col border border-slate-200/50 dark:border-slate-700 max-h-[95vh]">
            <div className="px-6 py-5 md:px-8 md:py-6 border-b border-slate-100 dark:border-slate-800 flex justify-between items-center bg-white dark:bg-slate-900 sticky top-0 z-10">
              <div>
                 <h3 className="text-xl font-black text-slate-900 dark:text-white flex items-center gap-3">{formData.id ? <Edit className="w-6 h-6 text-indigo-500"/> : <Plus className="w-6 h-6 text-[#2BB673]"/>} {formData.id ? 'Edit Data E-KAPAL' : 'Formulir Entri E-KAPAL'}</h3>
                 <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 font-medium hidden md:block">Silakan lengkapi informasi perpajakan dengan teliti.</p>
              </div>
              <button type="button" onClick={() => setIsModalOpen(false)} className="w-10 h-10 flex items-center justify-center bg-slate-100 dark:bg-slate-800 rounded-full hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors text-slate-600 dark:text-slate-300"><X className="w-5 h-5"/></button>
            </div>

            <form onSubmit={(e) => handleSimpan(e, false)} className="p-6 md:p-8 space-y-6 overflow-y-auto flex-1 pb-10 bg-slate-50/50 dark:bg-[#0A0F1C]/50">
              <div className="p-6 bg-gradient-to-br from-indigo-50 to-blue-50 dark:from-indigo-900/20 dark:to-blue-900/20 rounded-[2rem] border border-indigo-100/50 dark:border-indigo-800/50 shadow-sm relative overflow-hidden group">
                <div className="absolute right-[-20px] bottom-[-20px] opacity-10 transform group-hover:scale-110 transition-transform duration-700"><Wand2 className="w-32 h-32 text-indigo-500"/></div>
                <h4 className="text-base font-black text-indigo-900 dark:text-indigo-300 mb-2 flex items-center gap-2 relative z-10"><Wand2 className="w-5 h-5 text-indigo-500" /> Ekstrak Otomatis</h4>
                <p className="text-sm text-indigo-700/80 dark:text-indigo-400 mb-5 font-medium leading-relaxed max-w-xl relative z-10">Unggah file scan invoice/kuitansi (Maks. 10MB). Sistem akan membaca dan mengisi formulir ini secara otomatis.</p>
                <input type="file" id="ai-scan-upload" hidden accept=".pdf,.jpg,.jpeg,.png" onChange={handleAutoFill} />
                <button type="button" onClick={() => document.getElementById('ai-scan-upload').click()} disabled={isExtracting} className="w-full sm:w-auto px-6 py-3 bg-indigo-600 hover:bg-indigo-700 disabled:bg-indigo-400 text-white rounded-xl text-sm font-bold transition-all flex items-center justify-center gap-2 shadow-md hover:shadow-lg relative z-10">
                  {isExtracting ? <><Loader2 className="w-4 h-4 animate-spin"/> Menganalisis Dokumen...</> : <><UploadCloud className="w-4 h-4"/> Scan 1 Dokumen</>}
                </button>
              </div>

              <div className="bg-white dark:bg-slate-900 rounded-[2rem] border border-slate-200/60 dark:border-slate-800 p-6 md:p-8 space-y-6 shadow-sm">
                 <h4 className="font-bold text-slate-800 dark:text-white border-b border-slate-100 dark:border-slate-800 pb-3 flex items-center gap-2"><FileText className="w-4 h-4 text-[#2BB673]"/> Informasi Dasar</h4>
                 
                 <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                   <div className="space-y-2 group">
                      <label className="text-xs font-bold text-slate-500 uppercase tracking-wider group-focus-within:text-[#2BB673]">Tanggal Transaksi</label>
                      <input required type="date" name="tanggal" value={formData.tanggal} onChange={handleFormChange} className="w-full px-4 py-3 border border-slate-200 dark:border-slate-700 rounded-xl text-sm bg-slate-50 dark:bg-slate-800 dark:text-white focus:bg-white focus:ring-4 focus:ring-[#2BB673]/10 focus:border-[#2BB673] outline-none transition-all font-medium" />
                   </div>
                   <div className="space-y-2 group">
                      <label className="text-xs font-bold text-slate-500 uppercase tracking-wider group-focus-within:text-[#2BB673]">NPWP Vendor</label>
                      <input required type="text" name="npwp" value={formData.npwp} onChange={handleFormChange} placeholder="Contoh: 01.234.567.8-910.000" className="w-full px-4 py-3 border border-slate-200 dark:border-slate-700 rounded-xl text-sm bg-slate-50 dark:bg-slate-800 dark:text-white font-mono focus:bg-white focus:ring-4 focus:ring-[#2BB673]/10 focus:border-[#2BB673] outline-none transition-all placeholder:text-slate-300" />
                   </div>
                 </div>

                 <div className="grid grid-cols-1 gap-5">
                   <div className="space-y-2 group">
                      <label className="text-xs font-bold text-slate-500 uppercase tracking-wider group-focus-within:text-[#2BB673]">Nama Vendor (Penyedia)</label>
                      <input required type="text" name="vendor" value={formData.vendor} onChange={handleFormChange} placeholder="Nama perusahaan / toko" className="w-full px-4 py-3 border border-slate-200 dark:border-slate-700 rounded-xl text-sm bg-slate-50 dark:bg-slate-800 dark:text-white focus:bg-white focus:ring-4 focus:ring-[#2BB673]/10 focus:border-[#2BB673] outline-none transition-all font-medium placeholder:text-slate-300" />
                   </div>
                   <div className="space-y-2 group">
                      <label className="text-xs font-bold text-slate-500 uppercase tracking-wider group-focus-within:text-[#2BB673]">Uraian / Keterangan</label>
                      <textarea name="uraian" value={formData.uraian} onChange={handleFormChange} rows={2} className="w-full px-4 py-3 border border-slate-200 dark:border-slate-700 rounded-xl text-sm bg-slate-50 dark:bg-slate-800 dark:text-white focus:bg-white focus:ring-4 focus:ring-[#2BB673]/10 focus:border-[#2BB673] outline-none transition-all font-medium resize-none placeholder:text-slate-300" placeholder="Contoh: Pembelian peralatan kantor..."></textarea>
                   </div>
                 </div>
              </div>

              <div className="bg-white dark:bg-slate-900 rounded-[2rem] border border-slate-200/60 dark:border-slate-800 p-6 md:p-8 space-y-6 shadow-sm">
                 <h4 className="font-bold text-slate-800 dark:text-white border-b border-slate-100 dark:border-slate-800 pb-3 flex items-center gap-2"><Calculator className="w-4 h-4 text-[#2BB673]"/> Perhitungan Pajak</h4>

                 <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                   <div className="space-y-3 flex flex-col justify-start">
                     <label className="text-xs font-bold text-slate-500 uppercase tracking-wider">Nilai Invoice / DPP (Rp) <span className="text-slate-400 normal-case font-medium">(Pilihan)</span></label>
                     <input type="number" name="bruto" value={formData.bruto} onChange={handleFormChange} placeholder="0" className="w-full px-4 py-4 border border-slate-200 dark:border-slate-700 rounded-xl text-lg font-black bg-slate-50 dark:bg-slate-800 dark:text-white focus:bg-white focus:ring-4 focus:ring-[#2BB673]/10 focus:border-[#2BB673] outline-none transition-all" />
                     
                     <label className="flex items-center gap-2.5 mt-2 cursor-pointer p-2 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors w-max">
                       <div className="relative flex items-center justify-center">
                          <input type="checkbox" name="isTermasukPPN" checked={formData.isTermasukPPN} onChange={handleFormChange} className="peer w-5 h-5 bg-white dark:bg-slate-800 border-2 border-slate-300 dark:border-slate-600 rounded outline-none cursor-pointer appearance-none checked:bg-[#2BB673] checked:border-[#2BB673] focus:ring-2 focus:ring-[#2BB673]/30 transition-all" />
                          <Check className="w-3.5 h-3.5 text-white absolute pointer-events-none opacity-0 peer-checked:opacity-100 transition-opacity"/>
                       </div>
                       <span className="text-xs font-bold text-slate-600 dark:text-slate-300 select-none">Harga Sudah Termasuk PPN</span>
                     </label>
                   </div>
                   
                   <div className="space-y-3">
                     <label className="text-xs font-bold text-slate-500 uppercase tracking-wider">Jenis Pajak</label>
                     <select name="jenis" value={formData.jenis} onChange={handleFormChange} className="w-full px-4 py-4 border border-slate-200 dark:border-slate-700 rounded-xl text-base bg-slate-50 dark:bg-slate-800 dark:text-white font-bold focus:bg-white focus:ring-4 focus:ring-[#2BB673]/10 focus:border-[#2BB673] outline-none transition-all appearance-none cursor-pointer">
                       <option value="PPN">PPN (11%)</option>
                       <option value="PPh 21">PPh 21</option>
                       <option value="PPh 22">PPh 22</option>
                       <option value="PPh 23">PPh 23</option>
                       <option value="PPh Final">PPh Final</option>
                     </select>
                   </div>
                 </div>

                 <div className="bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-200/50 dark:border-emerald-500/20 p-5 md:p-6 rounded-2xl flex flex-col md:flex-row items-start md:items-center justify-between gap-5 relative overflow-hidden">
                    <div className="absolute top-0 right-0 w-32 h-32 bg-emerald-500/5 rounded-full blur-2xl"></div>
                    <div className="flex items-center gap-4 relative z-10">
                      <div className="w-12 h-12 bg-white dark:bg-slate-800 rounded-2xl flex items-center justify-center shadow-sm border border-emerald-100 dark:border-slate-700 shrink-0">
                        <Calculator className="w-6 h-6 text-[#2BB673]" />
                      </div>
                      <div>
                        <p className="text-xs font-black text-emerald-800 dark:text-emerald-400 uppercase tracking-widest mb-1">Nilai Pajak ({formData.jenis})</p>
                        <p className="text-[10px] font-medium text-emerald-600/80 dark:text-emerald-300/80 leading-relaxed max-w-xs">
                          Dihitung secara otomatis. Anda dapat mengubah nilai ini secara manual jika terdapat kesalahan pembulatan pada kuitansi fisik.
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center w-full md:w-auto relative z-10 bg-white dark:bg-slate-900 rounded-xl border border-emerald-200 dark:border-emerald-800 shadow-inner px-4 py-2 focus-within:ring-4 focus-within:ring-emerald-500/20 transition-all">
                      <span className="text-sm font-black text-slate-400 mr-2">Rp</span>
                      <input 
                        required type="number" name="nilaiPajak" value={formData.nilaiPajak} onChange={handleFormChange} 
                        className="w-full md:w-40 py-2 bg-transparent text-2xl font-black text-slate-900 dark:text-white outline-none text-right placeholder:text-slate-300" placeholder="0"
                      />
                    </div>
                 </div>
              </div>

              <div className="bg-white dark:bg-slate-900 rounded-[2rem] border border-slate-200/60 dark:border-slate-800 p-6 md:p-8 space-y-6 shadow-sm">
                <h4 className="font-bold text-slate-800 dark:text-white border-b border-slate-100 dark:border-slate-800 pb-3 flex items-center gap-2"><Receipt className="w-4 h-4 text-[#2BB673]" /> Data & Lampiran</h4>
                
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                  <div className="space-y-2 group">
                     <label className="text-xs font-bold text-slate-500 uppercase tracking-wider group-focus-within:text-[#2BB673]">Kode Billing</label>
                     <input type="text" maxLength={15} name="kodeBilling" value={formData.kodeBilling} onChange={handleFormChange} className="w-full px-4 py-3 border border-slate-200 dark:border-slate-700 rounded-xl text-sm font-mono font-bold tracking-wider bg-slate-50 dark:bg-slate-800 dark:text-white focus:bg-white focus:ring-4 focus:ring-[#2BB673]/10 focus:border-[#2BB673] outline-none transition-all placeholder:text-slate-300" placeholder="Opsional" />
                  </div>
                  <div className="space-y-2 group">
                     <label className="text-xs font-bold text-slate-500 uppercase tracking-wider group-focus-within:text-[#2BB673]">NTPN (Pilihan)</label>
                     <input type="text" maxLength={16} name="ntpn" value={formData.ntpn} onChange={handleFormChange} className="w-full px-4 py-3 border border-slate-200 dark:border-slate-700 rounded-xl text-sm font-mono font-bold tracking-wider uppercase bg-slate-50 dark:bg-slate-800 dark:text-white focus:bg-white focus:ring-4 focus:ring-[#2BB673]/10 focus:border-[#2BB673] outline-none transition-all placeholder:text-slate-300" placeholder="16 DIGIT" />
                  </div>
                  <div className="space-y-2 sm:col-span-2">
                    <label className="text-xs font-bold text-slate-500 uppercase tracking-wider">Unggah Bukti/Invoice (Maks. 10MB)</label>
                    <div className="relative group mt-1">
                      <input type="file" onChange={handleFileChange} className="absolute inset-0 w-full h-full opacity-0 cursor-pointer z-10" accept=".pdf,.jpg,.jpeg,.png" />
                      <div className={`w-full p-6 border-2 border-dashed rounded-2xl flex flex-col items-center justify-center gap-3 transition-all ${formData.arsipUrl ? 'border-[#2BB673] bg-emerald-50 dark:bg-emerald-500/10 text-emerald-700 dark:text-emerald-400' : 'border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/50 group-hover:bg-slate-100 dark:group-hover:bg-slate-800 text-slate-500 group-hover:border-slate-400 dark:group-hover:border-slate-500'}`}>
                        {formData.arsipUrl ? (
                           <>
                             <div className="w-10 h-10 bg-emerald-100 dark:bg-emerald-500/20 rounded-full flex items-center justify-center"><Check className="w-5 h-5 text-[#2BB673]"/></div>
                             <span className="font-bold text-sm text-center break-all">{formData.arsipName}</span>
                             <span className="text-[10px] text-emerald-600/70 font-medium">Klik untuk mengganti file</span>
                           </>
                        ) : (
                           <>
                             <div className="w-12 h-12 bg-white dark:bg-slate-700 rounded-full flex items-center justify-center shadow-sm"><Upload className="w-5 h-5 text-slate-400"/></div>
                             <div className="text-center">
                                <span className="font-bold text-sm block mb-1 text-slate-700 dark:text-slate-300">Tarik & Lepas File Di Sini</span>
                                <span className="text-xs text-slate-400 font-medium">Bisa format PDF, JPG, atau PNG</span>
                             </div>
                           </>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              <div className="pt-4 flex gap-4 flex-col md:flex-row items-center justify-end sticky bottom-0 bg-slate-50/90 dark:bg-[#0A0F1C]/90 backdrop-blur-md pb-2 -mx-2 px-2">
                <button type="submit" disabled={isLoading} className="w-full md:w-auto px-8 py-4 text-sm font-black tracking-wide text-white bg-gradient-to-r from-[#2BB673] to-[#1d8a55] hover:from-[#249F64] hover:to-[#176b42] rounded-2xl shadow-lg shadow-[#2BB673]/30 hover:shadow-xl hover:-translate-y-1 transition-all flex items-center justify-center gap-2">
                  {isLoading ? <><Loader2 className="w-5 h-5 animate-spin"/> Memproses...</> : <><Save className="w-4 h-4" /> {formData.id ? 'Simpan Data' : 'Tambah Data'}</>}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* --- MODAL INPUT NTPN BENDAHARA --- */}
      {ntpnModal.isOpen && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-[9999] flex items-end md:items-center justify-center md:p-4 animate-in fade-in duration-300">
          <div className="bg-white dark:bg-slate-900 w-full md:max-w-md rounded-t-[2rem] md:rounded-[2rem] p-8 md:p-10 dark:border dark:border-slate-800 text-center shadow-2xl relative overflow-hidden">
            <div className="absolute top-0 right-0 w-32 h-32 bg-amber-500/10 rounded-full blur-3xl pointer-events-none"></div>
            
            <div className="w-16 h-16 bg-amber-50 dark:bg-amber-500/10 rounded-2xl flex items-center justify-center mx-auto mb-5 border border-amber-100 dark:border-amber-500/20"><Lock className="w-8 h-8 text-amber-500" /></div>
            <h3 className="font-black text-slate-900 dark:text-white text-2xl mb-2">Validasi Setoran</h3>
            <p className="text-sm text-slate-500 dark:text-slate-400 font-medium mb-6">Silakan masukkan atau scan Nomor Transaksi Penerimaan Negara (NTPN).</p>
            
            <div className="mb-6 p-5 bg-gradient-to-br from-indigo-50 to-blue-50 dark:from-indigo-900/20 dark:to-blue-900/20 border border-indigo-100 dark:border-indigo-800/50 rounded-2xl text-left shadow-inner relative group">
               <Wand2 className="absolute right-[-10px] bottom-[-10px] w-20 h-20 text-indigo-500 opacity-5 group-hover:scale-110 transition-transform duration-500"/>
               <p className="text-[11px] text-indigo-800 dark:text-indigo-300 font-bold mb-3 leading-snug relative z-10">Punya foto/PDF Bukti Penerimaan Negara (BPN)? Scan untuk isi otomatis.</p>
               <input type="file" id="scan-ntpn-upload" hidden accept=".pdf,.jpg,.jpeg,.png" onChange={handleAutoFillNtpn} />
               <button type="button" onClick={() => document.getElementById('scan-ntpn-upload').click()} disabled={isExtractingNtpn} className="w-full py-3 bg-indigo-600 hover:bg-indigo-700 disabled:bg-indigo-400 text-white rounded-xl text-xs font-bold transition-all flex items-center justify-center gap-2 shadow-md relative z-10">{isExtractingNtpn ? <><Loader2 className="w-4 h-4 animate-spin"/> Membaca Bukti...</> : <><Wand2 className="w-4 h-4"/> Scan Pintar BPN</>}</button>
            </div>

            <div className="relative flex items-center mb-6">
               <div className="absolute inset-0 flex items-center"><div className="w-full border-t border-slate-200 dark:border-slate-800"></div></div>
               <div className="relative flex justify-center w-full"><span className="bg-white dark:bg-slate-900 px-4 text-[9px] font-black text-slate-400 uppercase tracking-widest">Atau Ketik Manual</span></div>
            </div>

            <input type="text" maxLength={16} value={ntpnModal.ntpnInput} onChange={(e) => setNtpnModal({...ntpnModal, ntpnInput: e.target.value.toUpperCase()})} className="w-full px-4 py-5 bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 rounded-2xl text-center font-mono font-black text-xl tracking-[0.2em] mb-8 text-slate-900 dark:text-white focus:bg-white focus:ring-4 focus:ring-[#2BB673]/10 focus:border-[#2BB673] outline-none transition-all placeholder:text-slate-300 placeholder:tracking-normal shadow-inner" placeholder="NTPN 16 DIGIT" />
            
            <div className="flex gap-4 flex-col-reverse sm:flex-row">
              <button type="button" onClick={() => setNtpnModal({ isOpen: false, txId: null, ntpnInput: '' })} className="w-full sm:w-1/3 py-3.5 font-bold border border-slate-200 rounded-xl text-slate-600 dark:text-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors">Batal</button>
              <button type="button" onClick={submitNtpn} className="w-full sm:w-2/3 py-3.5 font-bold bg-[#2BB673] hover:bg-[#249F64] text-white rounded-xl shadow-lg shadow-[#2BB673]/20 flex justify-center items-center gap-2 transition-transform active:scale-95"><CheckCircle2 className="w-5 h-5"/> Konfirmasi</button>
            </div>
          </div>
        </div>
      )}

      {/* --- MODAL KONFIRMASI HAPUS TRANSAKSI TUNGGAL --- */}
      {confirmDelete.isOpen && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-[9999] flex items-end md:items-center justify-center md:p-4 animate-in fade-in duration-200">
          <div className="bg-white dark:bg-slate-900 w-full md:max-w-sm rounded-t-[2rem] md:rounded-[2rem] p-8 dark:border dark:border-slate-800 text-center shadow-2xl">
            <div className="w-16 h-16 bg-rose-50 dark:bg-rose-500/10 rounded-full flex items-center justify-center mx-auto mb-5 border border-rose-100 dark:border-rose-500/20"><Trash2 className="w-8 h-8 text-rose-500" /></div>
            <h3 className="font-black text-slate-900 dark:text-white text-xl mb-2">Hapus Data?</h3>
            <p className="text-sm text-slate-500 dark:text-slate-400 mb-8 font-medium leading-relaxed">Data pajak ini akan dihapus secara permanen dari database. Apakah Anda yakin?</p>
            <div className="flex gap-3 flex-col-reverse sm:flex-row">
              <button type="button" onClick={() => setConfirmDelete({ isOpen: false, txId: null })} className="w-full py-3.5 font-bold border border-slate-200 rounded-xl text-slate-600 dark:text-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors">Batal</button>
              <button type="button" onClick={executeDeleteTx} className="w-full py-3.5 font-bold bg-rose-500 hover:bg-rose-600 text-white rounded-xl shadow-lg shadow-rose-500/20 flex justify-center items-center gap-2 transition-transform active:scale-95"><Trash2 className="w-4 h-4" /> Hapus</button>
            </div>
          </div>
        </div>
      )}

      {/* --- MODAL KONFIRMASI HAPUS USER --- */}
      {confirmDeleteUser.isOpen && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-[9999] flex items-end md:items-center justify-center md:p-4 animate-in fade-in duration-200">
          <div className="bg-white dark:bg-slate-900 w-full md:max-w-sm rounded-t-[2rem] md:rounded-[2rem] p-8 dark:border dark:border-slate-800 text-center shadow-2xl">
            <div className="w-16 h-16 bg-rose-50 dark:bg-rose-500/10 rounded-full flex items-center justify-center mx-auto mb-5 border border-rose-100 dark:border-rose-500/20"><AlertTriangle className="w-8 h-8 text-rose-500" /></div>
            <h3 className="font-black text-slate-900 dark:text-white text-xl mb-2">Hapus Akun?</h3>
            <p className="text-sm text-slate-500 dark:text-slate-400 mb-8 font-medium leading-relaxed">Akun pengguna ini akan dinonaktifkan dan dihapus secara permanen. Apakah Anda yakin?</p>
            <div className="flex gap-3 flex-col-reverse sm:flex-row">
              <button type="button" onClick={() => setConfirmDeleteUser({ isOpen: false, userId: null })} className="w-full py-3.5 font-bold border border-slate-200 rounded-xl text-slate-600 dark:text-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors">Batal</button>
              <button type="button" onClick={executeDeleteUser} className="w-full py-3.5 font-bold bg-rose-500 hover:bg-rose-600 text-white rounded-xl shadow-lg shadow-rose-500/20 flex justify-center items-center gap-2 transition-transform active:scale-95"><Trash2 className="w-4 h-4" /> Hapus</button>
            </div>
          </div>
        </div>
      )}

      {/* --- MODAL KONFIRMASI DATA GANDA (MANUAL INPUT) --- */}
      {confirmDuplicate.isOpen && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-[9999] flex items-end md:items-center justify-center md:p-4 animate-in fade-in duration-200">
          <div className="bg-white dark:bg-slate-900 w-full md:max-w-md rounded-t-[2rem] md:rounded-[2rem] p-8 dark:border dark:border-slate-800 text-center shadow-2xl relative overflow-hidden">
            <div className="absolute top-0 right-0 w-32 h-32 bg-amber-500/10 rounded-full blur-3xl pointer-events-none"></div>
            <div className="w-16 h-16 bg-amber-50 dark:bg-amber-500/10 rounded-full flex items-center justify-center mx-auto mb-5 border border-amber-100 dark:border-amber-500/20"><AlertTriangle className="w-8 h-8 text-amber-500" /></div>
            <h3 className="font-black text-slate-900 dark:text-white text-xl mb-2">Potensi Data Ganda</h3>
            <p className="text-sm text-slate-500 dark:text-slate-400 mb-8 font-medium leading-relaxed">Sistem mendeteksi adanya data lain yang memiliki <strong>Vendor, Tanggal, Jenis, dan Jumlah yang sama</strong>. Apakah Anda yakin ini adalah tagihan yang berbeda?</p>
            <div className="flex gap-4 flex-col-reverse sm:flex-row">
              <button type="button" onClick={() => setConfirmDuplicate({ isOpen: false })} className="w-full py-3.5 font-bold border border-slate-200 rounded-xl text-slate-600 dark:text-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors">Periksa Kembali</button>
              <button type="button" onClick={() => { setConfirmDuplicate({ isOpen: false }); handleSimpan(null, true); }} className="w-full py-3.5 font-bold bg-amber-500 hover:bg-amber-600 text-white rounded-xl shadow-lg shadow-amber-500/20 flex justify-center items-center gap-2 transition-transform active:scale-95">Teruskan Simpan</button>
            </div>
          </div>
        </div>
      )}

      {/* --- MODAL PENGATURAN USER --- */}
      {isUserModalOpen && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-[9999] flex items-end md:items-center justify-center md:p-4 animate-in fade-in duration-300">
          <div className="bg-white dark:bg-slate-900 w-full md:max-w-md rounded-t-[2rem] md:rounded-[2rem] shadow-2xl overflow-hidden flex flex-col border border-slate-200/50 dark:border-slate-700">
             <div className="px-6 py-5 md:px-8 md:py-6 border-b border-slate-100 dark:border-slate-800 flex justify-between items-center bg-white dark:bg-slate-900 sticky top-0 z-10">
               <div>
                  <h3 className="text-xl font-black text-slate-900 dark:text-white flex items-center gap-3">{userFormData.id ? <Edit className="w-6 h-6 text-indigo-500"/> : <UserPlus className="w-6 h-6 text-[#2BB673]"/>} {userFormData.id ? 'Edit Pengguna' : 'Pengguna Baru'}</h3>
               </div>
               <button type="button" onClick={() => setIsUserModalOpen(false)} className="w-10 h-10 flex items-center justify-center bg-slate-100 dark:bg-slate-800 rounded-full hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors text-slate-600 dark:text-slate-300"><X className="w-5 h-5"/></button>
             </div>
             
             <form onSubmit={handleSaveUser} className="p-6 md:p-8 space-y-5 bg-slate-50/50 dark:bg-[#0A0F1C]/50">
               <div className="space-y-2 group">
                  <label className="text-xs font-bold text-slate-500 uppercase tracking-wider group-focus-within:text-[#2BB673]">Nama Lengkap</label>
                  <input required type="text" value={userFormData.name} onChange={(e) => setUserFormData({...userFormData, name: e.target.value})} className="w-full px-4 py-3 border border-slate-200 dark:border-slate-700 rounded-xl text-sm bg-slate-50 dark:bg-slate-800 dark:text-white focus:bg-white focus:ring-4 focus:ring-[#2BB673]/10 focus:border-[#2BB673] outline-none transition-all font-medium" />
               </div>
               <div className="space-y-2 group">
                  <label className="text-xs font-bold text-slate-500 uppercase tracking-wider group-focus-within:text-[#2BB673]">ID Pengguna (Username)</label>
                  <input required type="text" value={userFormData.username} onChange={(e) => setUserFormData({...userFormData, username: e.target.value})} className="w-full px-4 py-3 border border-slate-200 dark:border-slate-700 rounded-xl text-sm bg-slate-50 dark:bg-slate-800 dark:text-white focus:bg-white focus:ring-4 focus:ring-[#2BB673]/10 focus:border-[#2BB673] outline-none transition-all font-medium" />
               </div>
               <div className="space-y-2 group">
                  <label className="text-xs font-bold text-slate-500 uppercase tracking-wider group-focus-within:text-[#2BB673]">Kata Sandi {userFormData.id && <span className="text-slate-400 normal-case">(Kosongkan jika tak ingin diubah)</span>}</label>
                  <input type="password" required={!userFormData.id} value={userFormData.password} onChange={(e) => setUserFormData({...userFormData, password: e.target.value})} className="w-full px-4 py-3 border border-slate-200 dark:border-slate-700 rounded-xl text-sm bg-slate-50 dark:bg-slate-800 dark:text-white focus:bg-white focus:ring-4 focus:ring-[#2BB673]/10 focus:border-[#2BB673] outline-none transition-all font-medium placeholder:text-slate-300" placeholder="••••••••" />
               </div>
               <div className="space-y-2 group">
                  <label className="text-xs font-bold text-slate-500 uppercase tracking-wider group-focus-within:text-[#2BB673]">Tingkat Akses (Role)</label>
                  <select value={userFormData.role} onChange={(e) => setUserFormData({...userFormData, role: e.target.value})} className="w-full px-4 py-3 border border-slate-200 dark:border-slate-700 rounded-xl text-sm bg-slate-50 dark:bg-slate-800 dark:text-white focus:bg-white focus:ring-4 focus:ring-[#2BB673]/10 focus:border-[#2BB673] outline-none transition-all font-bold appearance-none cursor-pointer">
                    <option value="staf">Staf (Input Data)</option>
                    <option value="bendahara">Bendahara (Validasi Setor & Lapor)</option>
                    <option value="admin">Administrator (Akses Penuh)</option>
                  </select>
               </div>
               
               <div className="pt-4 flex gap-4 flex-col md:flex-row items-center justify-end">
                 <button type="button" onClick={() => setIsUserModalOpen(false)} className="w-full md:w-auto px-6 py-3.5 font-bold border border-slate-200 rounded-xl text-slate-600 dark:text-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors">Batal</button>
                 <button type="submit" disabled={isLoading} className="w-full md:w-auto px-8 py-3.5 text-sm font-black tracking-wide text-white bg-[#2BB673] hover:bg-[#249F64] rounded-xl shadow-lg shadow-[#2BB673]/30 hover:shadow-xl hover:-translate-y-1 transition-all flex items-center justify-center gap-2">
                   {isLoading ? <Loader2 className="w-4 h-4 animate-spin"/> : <Save className="w-4 h-4" />} Simpan
                 </button>
               </div>
             </form>
          </div>
        </div>
      )}

    </div>
  );
}