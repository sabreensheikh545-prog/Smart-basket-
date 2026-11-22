import React, { useState } from 'react';
import {
  Building2,
  CheckCircle2,
  Database,
  Download,
  FileJson,
  FileSpreadsheet,
  MapPin,
  Plus,
  Star,
  Trash2,
} from 'lucide-react';
import {
  Category,
  DEFAULT_WAREHOUSE_HUB_ID,
  Order,
  Product,
  PromoCode,
  SellerProfile,
  StoreSettings,
  User,
  WarehouseHub,
} from '../types';
import { saveWarehousesFirestore } from '../services/firestoreService';
import {
  exportFullStoreBackupJson,
  exportOrdersToCsv,
  exportProductsToCsv,
  exportSellersToCsv,
  exportUsersToCsv,
} from '../utils/csvExport';

interface AdminWarehouseBackupPanelProps {
  warehouses: WarehouseHub[];
  products: Product[];
  categories: Category[];
  orders: Order[];
  sellers: SellerProfile[];
  users: User[];
  promos: PromoCode[];
  storeSettings: StoreSettings;
  onWarehousesUpdated: (next: WarehouseHub[]) => void;
  onToast: (text: string, type?: 'success' | 'error' | 'info') => void;
}

export const AdminWarehouseBackupPanel: React.FC<AdminWarehouseBackupPanelProps> = ({
  warehouses,
  products,
  categories,
  orders,
  sellers,
  users,
  promos,
  storeSettings,
  onWarehousesUpdated,
  onToast,
}) => {
  const [hubName, setHubName] = useState('');
  const [hubPincode, setHubPincode] = useState('');
  const [hubCity, setHubCity] = useState('New Delhi');
  const [hubAddress, setHubAddress] = useState('');
  const [savingHubs, setSavingHubs] = useState(false);

  const persistHubs = async (next: WarehouseHub[], successMsg: string) => {
    setSavingHubs(true);
    try {
      const res = await saveWarehousesFirestore(next);
      onWarehousesUpdated(res.warehouses);
      onToast(res.success ? successMsg : res.message, res.success ? 'success' : 'error');
    } finally {
      setSavingHubs(false);
    }
  };

  const handleAddHub = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = hubName.trim();
    const cleanPin = hubPincode.replace(/\D/g, '').slice(0, 6);
    if (!cleanName || cleanPin.length !== 6) {
      onToast('Enter a valid hub name and 6-digit Delhi NCR pincode.', 'error');
      return;
    }
    const id = `wh_${cleanPin}_${Date.now().toString(36).slice(-4)}`;
    const newHub: WarehouseHub = {
      id,
      name: cleanName.includes(cleanPin) ? cleanName : `${cleanName} - ${cleanPin}`,
      pincode: cleanPin,
      city: hubCity.trim() || 'New Delhi',
      address: hubAddress.trim() || `${cleanName}, ${hubCity.trim() || 'New Delhi'} - ${cleanPin}`,
      isDefault: warehouses.length === 0,
      active: true,
      created_at: new Date().toISOString(),
    };
    const next = [...warehouses, newHub];
    await persistHubs(next, `Warehouse hub "${newHub.name}" added.`);
    setHubName('');
    setHubPincode('');
    setHubCity('New Delhi');
    setHubAddress('');
  };

  const handleSetDefault = async (hubId: string) => {
    const next = warehouses.map((w) => ({
      ...w,
      isDefault: w.id === hubId,
      active: w.id === hubId ? true : w.active,
    }));
    await persistHubs(next, 'Default dispatch warehouse updated.');
  };

  const handleToggleActive = async (hub: WarehouseHub) => {
    if (hub.isDefault && hub.active) {
      onToast('Cannot deactivate the Default Main Hub. Switch default first.', 'error');
      return;
    }
    const next = warehouses.map((w) => (w.id === hub.id ? { ...w, active: !w.active } : w));
    await persistHubs(
      next,
      `${hub.name} marked ${hub.active ? 'Inactive' : 'Active'}.`
    );
  };

  const handleDeleteHub = async (hub: WarehouseHub) => {
    if (hub.isDefault || hub.id === DEFAULT_WAREHOUSE_HUB_ID) {
      onToast('Bawana Main Hub / Default Hub cannot be removed.', 'error');
      return;
    }
    const next = warehouses.filter((w) => w.id !== hub.id);
    await persistHubs(next, `Removed warehouse hub "${hub.name}".`);
  };

  const getHubUnitCount = (hubId: string) =>
    products.reduce((sum, p) => {
      if (p.warehouseStock && typeof p.warehouseStock[hubId] === 'number') {
        return sum + p.warehouseStock[hubId];
      }
      if (hubId === (p.primaryWarehouseId || DEFAULT_WAREHOUSE_HUB_ID) && !p.warehouseStock) {
        return sum + p.stock;
      }
      return sum;
    }, 0);

  return (
    <div className="space-y-6">
      {/* Multi-Warehouse Hub Manager */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <Building2 className="w-5 h-5 text-[#2874F0]" />
              Multi-Warehouse &amp; Delhi NCR Dispatch Hubs
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Manage Smart Basket fulfillment hubs. Stock deducts atomically on order placement and automatically reconciles back on cancellation or return.
            </p>
          </div>
          <span className="text-xs font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2.5 py-1 rounded-lg">
            {warehouses.filter((w) => w.active).length} Active Hub{warehouses.filter((w) => w.active).length === 1 ? '' : 's'}
          </span>
        </div>

        {/* Existing Hubs */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {warehouses.map((hub) => {
            const units = getHubUnitCount(hub.id);
            return (
              <div
                key={hub.id}
                className={`p-4 rounded-xl border transition ${
                  hub.isDefault
                    ? 'bg-blue-50/40 border-blue-200'
                    : hub.active
                    ? 'bg-slate-50 border-slate-200'
                    : 'bg-slate-50/60 border-slate-200 opacity-70'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <p className="text-sm font-bold text-slate-900">{hub.name}</p>
                      {hub.isDefault && (
                        <span className="text-[10px] font-bold uppercase text-blue-700 bg-blue-100 px-2 py-0.5 rounded">
                          Default Hub
                        </span>
                      )}
                      {!hub.active && (
                        <span className="text-[10px] font-bold uppercase text-slate-600 bg-slate-200 px-2 py-0.5 rounded">
                          Inactive
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-slate-500 mt-1 flex items-center gap-1">
                      <MapPin className="w-3.5 h-3.5 shrink-0 text-slate-400" />
                      {hub.address}
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="text-lg font-extrabold text-slate-900 tabular-nums leading-none">
                      {units}
                    </p>
                    <p className="text-[10px] font-semibold text-slate-500 mt-0.5">Units</p>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 mt-3 pt-2.5 border-t border-slate-200/70">
                  <span className="text-[11px] font-semibold text-slate-600 tabular-nums">
                    PIN: {hub.pincode} · {hub.city}
                  </span>
                  <div className="flex items-center gap-1.5">
                    {!hub.isDefault && (
                      <button
                        type="button"
                        disabled={savingHubs}
                        onClick={() => handleSetDefault(hub.id)}
                        className="px-2.5 py-1 rounded-lg bg-white border border-slate-200 text-[11px] font-bold text-[#2874F0] hover:bg-blue-50 transition inline-flex items-center gap-1"
                      >
                        <Star className="w-3 h-3" />
                        Set Default
                      </button>
                    )}
                    {!hub.isDefault && (
                      <button
                        type="button"
                        disabled={savingHubs}
                        onClick={() => handleToggleActive(hub)}
                        className="px-2.5 py-1 rounded-lg bg-white border border-slate-200 text-[11px] font-bold text-slate-700 hover:bg-slate-100 transition"
                      >
                        {hub.active ? 'Pause' : 'Activate'}
                      </button>
                    )}
                    {!hub.isDefault && hub.id !== DEFAULT_WAREHOUSE_HUB_ID && (
                      <button
                        type="button"
                        disabled={savingHubs}
                        onClick={() => handleDeleteHub(hub)}
                        className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50 transition"
                        title="Delete hub"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        {/* Add New Delhi NCR Hub Form */}
        <form
          onSubmit={handleAddHub}
          className="pt-3 border-t border-slate-100 grid grid-cols-1 sm:grid-cols-12 gap-2.5"
        >
          <div className="sm:col-span-4">
            <label className="text-[11px] font-bold text-slate-600 block mb-1">
              New Hub Name *
            </label>
            <input
              type="text"
              value={hubName}
              onChange={(e) => setHubName(e.target.value)}
              placeholder="e.g. Rohini Sector 18 Hub"
              className="w-full h-10 px-3 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-900 focus:outline-none focus:border-[#2874F0]"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="text-[11px] font-bold text-slate-600 block mb-1">Pincode *</label>
            <input
              type="text"
              inputMode="numeric"
              maxLength={6}
              value={hubPincode}
              onChange={(e) => setHubPincode(e.target.value.replace(/\D/g, '').slice(0, 6))}
              placeholder="110089"
              className="w-full h-10 px-3 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-900 tabular-nums focus:outline-none focus:border-[#2874F0]"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="text-[11px] font-bold text-slate-600 block mb-1">City</label>
            <input
              type="text"
              value={hubCity}
              onChange={(e) => setHubCity(e.target.value)}
              placeholder="New Delhi"
              className="w-full h-10 px-3 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-900 focus:outline-none focus:border-[#2874F0]"
            />
          </div>
          <div className="sm:col-span-4">
            <label className="text-[11px] font-bold text-slate-600 block mb-1">
              Hub Street Address
            </label>
            <div className="flex gap-2">
              <input
                type="text"
                value={hubAddress}
                onChange={(e) => setHubAddress(e.target.value)}
                placeholder="Plot / Sector / Landmark"
                className="flex-1 min-w-0 h-10 px-3 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-900 focus:outline-none focus:border-[#2874F0]"
              />
              <button
                type="submit"
                disabled={savingHubs}
                className="px-3.5 h-10 rounded-lg bg-[#2874F0] text-white text-xs font-bold hover:bg-[#1e60d5] disabled:opacity-60 transition inline-flex items-center gap-1 shrink-0"
              >
                <Plus className="w-4 h-4" />
                Add Hub
              </button>
            </div>
          </div>
        </form>
      </div>

      {/* Store Backup & Recovery (JSON + CSV Exports) */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <Database className="w-5 h-5 text-emerald-600" />
              Store Data Backup &amp; Export
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Download complete Firestore snapshots of your Smart Basket catalog, orders, sellers, and customers as portable JSON or Excel-ready CSV files.
            </p>
          </div>
          <span className="inline-flex items-center gap-1 text-[11px] font-bold text-slate-600 bg-slate-100 px-2.5 py-1 rounded-lg">
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
            Live Firestore Synced
          </span>
        </div>

        {/* Full JSON Backup CTA */}
        <div className="p-4 rounded-xl bg-slate-900 text-white flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-sm font-bold flex items-center gap-2">
              <FileJson className="w-4 h-4 text-amber-400" />
              Complete Store Backup Bundle (.JSON)
            </p>
            <p className="text-xs text-slate-300 mt-0.5 tabular-nums">
              {products.length} Products · {orders.length} Orders · {sellers.length} Sellers · {users.length} Customers · {warehouses.length} Warehouses
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              const res = exportFullStoreBackupJson({
                storeSettings,
                warehouses,
                categories,
                products,
                orders,
                sellers,
                users,
                promos,
              });
              onToast(`Downloaded full store backup (${res.filename})`, 'success');
            }}
            className="px-4 py-2.5 rounded-lg bg-[#FFE500] text-slate-900 text-xs font-extrabold hover:bg-amber-300 transition inline-flex items-center gap-1.5 min-h-[40px]"
          >
            <Download className="w-4 h-4" />
            Download Full JSON Backup
          </button>
        </div>

        {/* Individual CSV Exports */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
          <button
            type="button"
            onClick={() => {
              const res = exportProductsToCsv(products, categories, warehouses);
              onToast(`Exported ${res.exportedCount} products to ${res.filename}`, 'success');
            }}
            className="p-3 rounded-xl border border-slate-200 bg-slate-50 hover:bg-blue-50 hover:border-blue-200 transition text-left flex items-center justify-between gap-2 min-h-[48px]"
          >
            <div>
              <p className="text-xs font-bold text-slate-900">Products CSV</p>
              <p className="text-[11px] text-slate-500 tabular-nums">{products.length} items + hub stock</p>
            </div>
            <FileSpreadsheet className="w-4 h-4 text-[#2874F0] shrink-0" />
          </button>

          <button
            type="button"
            onClick={() => {
              const res = exportOrdersToCsv(orders);
              onToast(`Exported ${res.exportedCount} orders to ${res.filename}`, 'success');
            }}
            className="p-3 rounded-xl border border-slate-200 bg-slate-50 hover:bg-blue-50 hover:border-blue-200 transition text-left flex items-center justify-between gap-2 min-h-[48px]"
          >
            <div>
              <p className="text-xs font-bold text-slate-900">Orders CSV</p>
              <p className="text-[11px] text-slate-500 tabular-nums">{orders.length} orders ledger</p>
            </div>
            <FileSpreadsheet className="w-4 h-4 text-[#2874F0] shrink-0" />
          </button>

          <button
            type="button"
            onClick={() => {
              const res = exportSellersToCsv(sellers);
              onToast(`Exported ${res.exportedCount} sellers to ${res.filename}`, 'success');
            }}
            className="p-3 rounded-xl border border-slate-200 bg-slate-50 hover:bg-blue-50 hover:border-blue-200 transition text-left flex items-center justify-between gap-2 min-h-[48px]"
          >
            <div>
              <p className="text-xs font-bold text-slate-900">Sellers CSV</p>
              <p className="text-[11px] text-slate-500 tabular-nums">{sellers.length} partner accounts</p>
            </div>
            <FileSpreadsheet className="w-4 h-4 text-[#2874F0] shrink-0" />
          </button>

          <button
            type="button"
            onClick={() => {
              const res = exportUsersToCsv(users);
              onToast(`Exported ${res.exportedCount} customers to ${res.filename}`, 'success');
            }}
            className="p-3 rounded-xl border border-slate-200 bg-slate-50 hover:bg-blue-50 hover:border-blue-200 transition text-left flex items-center justify-between gap-2 min-h-[48px]"
          >
            <div>
              <p className="text-xs font-bold text-slate-900">Customers CSV</p>
              <p className="text-[11px] text-slate-500 tabular-nums">{users.length} registered users</p>
            </div>
            <FileSpreadsheet className="w-4 h-4 text-[#2874F0] shrink-0" />
          </button>
        </div>
      </div>
    </div>
  );
};
