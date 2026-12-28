import React from 'react';
import {
  BarChart3,
  CalendarRange,
  Coins,
  Database as DatabaseIcon,
  Euro,
  Factory as FactoryIcon,
  FileBadge,
  FileCheck2,
  FolderKanban as FolderKanbanIcon,
  Globe,
  Gem,
  Hammer,
  House,
  Layers,
  Printer,
  Package,
  ShoppingBag,
  ShoppingCart,
  ScrollText,
  Settings as SettingsIcon,
  Users,
  UserCheck,
  Warehouse,
  type LucideIcon,
  BookOpen,
  HandHeart,
  Wrench,
  Wallet,
} from 'lucide-react';
import type { AdminPage, EmployeePage, MobileAdminPage, SellerPage } from './pageIds';

export interface SurfaceNavItem<TPage extends string> {
  id: TPage;
  icon: LucideIcon;
  label: string;
  /** For narrow places: under an icon in the rail, the dock and the phone menu. */
  short?: string;
  /** Other words people search this page by. */
  keywords?: string;
}

export interface NavSection<TPage extends string> {
  title: string;
  items: SurfaceNavItem<TPage>[];
}

/** One stop of the navigation rail: a part of the business with its pages. */
export interface NavArea<TPage extends string> extends NavSection<TPage> {
  id: string;
  icon: LucideIcon;
}

export const adminNavAreas: NavArea<AdminPage>[] = [
  {
    id: 'home',
    title: 'Αρχική',
    icon: House,
    items: [
      { id: 'dashboard', icon: House, label: 'Αρχική', keywords: 'πινακας ελεγχου dashboard συνοψη' },
    ],
  },
  {
    id: 'sales',
    title: 'Πωλήσεις',
    icon: ShoppingBag,
    items: [
      { id: 'orders', icon: ShoppingCart, label: 'Παραγγελίες', keywords: 'orders αποστολες' },
      { id: 'offers', icon: FileBadge, label: 'Προσφορές', keywords: 'offers' },
      { id: 'legal', icon: FileCheck2, label: 'Παραστατικά', keywords: 'τιμολογια τιμολογιο δελτιο αποστολης πιστωτικα ααδε mydata invoice' },
      { id: 'deliveries', icon: CalendarRange, label: 'Ημερολόγιο', keywords: 'παραδοσεις ημερομηνιες calendar' },
      { id: 'customers', icon: Users, label: 'Πελάτες', keywords: 'επαφες αφμ customers' },
      { id: 'sellers', icon: UserCheck, label: 'Πλασιέ', keywords: 'πωλητες προμηθειες sellers' },
    ],
  },
  {
    id: 'workshop',
    title: 'Εργαστήριο',
    icon: Hammer,
    items: [
      { id: 'production', icon: FactoryIcon, label: 'Παραγωγή', keywords: 'παρτιδες σταδια χυτευση production' },
      { id: 'consignments', icon: HandHeart, label: 'Παρακαταθήκες', keywords: 'consignments' },
      { id: 'repairs', icon: Wrench, label: 'Επισκευές', keywords: 'service repairs' },
    ],
  },
  {
    id: 'catalog',
    title: 'Κατάλογος',
    icon: Gem,
    items: [
      { id: 'registry', icon: DatabaseIcon, label: 'Μητρώο Κωδικών', short: 'Μητρώο', keywords: 'προιοντα sku κωδικοι products' },
      { id: 'inventory', icon: Warehouse, label: 'Αποθήκη & Στοκ', short: 'Αποθήκη', keywords: 'αποθεμα απογραφη stock inventory' },
      { id: 'collections', icon: FolderKanbanIcon, label: 'Συλλογές', keywords: 'collections' },
      { id: 'resources', icon: Layers, label: 'Υλικά & Λάστιχα', short: 'Υλικά', keywords: 'πετρες καλουπια materials' },
      { id: 'suppliers', icon: Globe, label: 'Προμηθευτές & Συνεργάτες', short: 'Προμηθευτές', keywords: 'εισαγωγες αγορες suppliers' },
      { id: 'batch-print', icon: Printer, label: 'Μαζική Εκτύπωση', short: 'Εκτύπωση', keywords: 'ετικετες barcode print φωτογραφικος' },
    ],
  },
  {
    id: 'money',
    title: 'Οικονομικά',
    icon: Coins,
    items: [
      { id: 'finance', icon: Wallet, label: 'Έσοδα & έξοδα', short: 'Έσοδα-έξοδα', keywords: 'οικονομικος ελεγχος εισπραξεις οφειλες αναλυση υπολοιπα finance' },
      { id: 'pricing', icon: Euro, label: 'Τιμολόγηση', keywords: 'τιμες ασημι κοστος pricing' },
      { id: 'pricelist', icon: ScrollText, label: 'Τιμοκατάλογος', keywords: 'χονδρικη τιμες pricelist' },
    ],
  },
];

export const adminSettingsItem: SurfaceNavItem<AdminPage> = { id: 'settings', icon: SettingsIcon, label: 'Ρυθμίσεις', keywords: 'χρηστες αντιγραφα backup settings' };

/** The phone has the same areas. The analysis is a page of its own there, not a tab of the finance page. */
export const mobileAdminNavAreas: NavArea<MobileAdminPage>[] = adminNavAreas.map((area) =>
  area.id === 'money'
    ? { ...area, items: [...area.items, { id: 'analytics' as const, icon: BarChart3, label: 'Στατιστικά', keywords: 'αναλυση τζιρος στατιστικα analytics' }] }
    : area,
);

/** The three pages of the phone dock; everything else is one tap further, in the menu. */
export const mobileAdminDockItems: SurfaceNavItem<MobileAdminPage>[] = [
  { id: 'dashboard', icon: House, label: 'Αρχική' },
  { id: 'registry', icon: DatabaseIcon, label: 'Μητρώο' },
  { id: 'orders', icon: ShoppingCart, label: 'Παραγγελίες' },
];

export const employeeNavSections: NavSection<EmployeePage>[] = [
  {
    title: 'Κατάστημα',
    items: [
      { id: 'dashboard', icon: House, label: 'Αρχική' },
      { id: 'registry', icon: DatabaseIcon, label: 'Προϊόντα & Τιμές', short: 'Προϊόντα' },
      { id: 'collections', icon: FolderKanbanIcon, label: 'Συλλογές' },
      { id: 'inventory', icon: Package, label: 'Αποθήκη' },
    ],
  },
  {
    title: 'Πελάτες',
    items: [
      { id: 'customers', icon: Users, label: 'Επαφές' },
      { id: 'consignments', icon: HandHeart, label: 'Παρακαταθήκες' },
      { id: 'repairs', icon: Wrench, label: 'Επισκευές' },
    ],
  },
  {
    title: 'Εργαστήριο',
    items: [
      { id: 'production', icon: FactoryIcon, label: 'Ροή Παραγωγής', short: 'Παραγωγή' },
    ],
  },
];

export const employeeNavItems: SurfaceNavItem<EmployeePage>[] =
  employeeNavSections.flatMap((section) => section.items);

export const sellerNavSections: NavSection<SellerPage>[] = [
  {
    title: 'Πωλήσεις',
    items: [
      { id: 'dashboard', icon: House, label: 'Αρχική' },
      { id: 'orders', icon: ShoppingCart, label: 'Παραγγελίες' },
      { id: 'customers', icon: Users, label: 'Πελάτες' },
    ],
  },
  {
    title: 'Κατάλογος',
    items: [
      { id: 'catalog', icon: BookOpen, label: 'Κατάλογος' },
      { id: 'collections', icon: FolderKanbanIcon, label: 'Συλλογές' },
    ],
  },
  {
    title: 'Εξυπηρέτηση',
    items: [
      { id: 'consignments', icon: HandHeart, label: 'Παρακαταθήκες' },
      { id: 'repairs', icon: Wrench, label: 'Επισκευές' },
    ],
  },
];

export const sellerNavItems: SurfaceNavItem<SellerPage>[] = sellerNavSections.flatMap((section) => section.items);

export function renderNavIcon(Icon: LucideIcon, size = 18, strokeWidth = 2) {
  return React.createElement(Icon, { size, strokeWidth });
}
