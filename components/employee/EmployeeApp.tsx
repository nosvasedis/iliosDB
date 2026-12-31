import React, { Suspense, lazy, useCallback, useState } from 'react';
import EmployeeDashboard from './EmployeeDashboard';
import EmployeeRegistry from './EmployeeRegistry';
import EmployeeCollections from './EmployeeCollections';
import { Product, ProductVariant } from '../../types';
import type { EmployeePage } from '../../surfaces/pageIds';
import { employeeNavItems, employeeNavSections } from '../../surfaces/navConfig';
import IliosLoader from '../ui/IliosLoader';
import { PriceModeSession } from '../catalog/priceMode';
import AppShell, { type ShellConnectivity } from '../shell/AppShell';
import { ViewportProvider } from '../shell/viewport';

// Load secondary screens on demand so the store shell opens quickly on phones.
const EmployeeCustomers = lazy(() => import('./EmployeeCustomers'));
const EmployeeProduction = lazy(() => import('./EmployeeProduction'));
const EmployeeInventory = lazy(() => import('./EmployeeInventory'));
const ConsignmentsPage = lazy(() => import('../consignments/ConsignmentsPage'));
const RepairsPage = lazy(() => import('../repairs/RepairsPage'));

type PrintItem = { product: Product; variant?: ProductVariant; quantity: number, format?: 'standard' | 'simple' | 'retail' };

interface Props {
    setPrintItems?: (items: PrintItem[]) => void;
    connectivity: ShellConnectivity;
}

const pageLabel = (page: EmployeePage) => employeeNavItems.find((i) => i.id === page)?.label ?? '';
const navItem = (id: EmployeePage) => employeeNavItems.find((i) => i.id === id)!;
const STORE_BAR_ITEMS = [navItem('dashboard'), navItem('registry'), navItem('collections')] as const;

/** Screens whose filters and scroll position survive switching away and back. */
const KEEP_ALIVE_PAGES: EmployeePage[] = ['registry', 'collections'];

const hiddenPageStyle: React.CSSProperties = {
    position: 'absolute',
    inset: 0,
    visibility: 'hidden',
    pointerEvents: 'none',
    contentVisibility: 'hidden',
};

function StoreWorkspace({ setPrintItems, connectivity }: Props) {
    const [activePage, setActivePage] = useState<EmployeePage>('dashboard');
    const [visited, setVisited] = useState<ReadonlySet<EmployeePage>>(() => new Set<EmployeePage>(['dashboard']));

    const navigate = useCallback((page: EmployeePage) => {
        setActivePage(page);
        setVisited((prev) => (prev.has(page) ? prev : new Set(prev).add(page)));
    }, []);

    const loadingView = (detail: string) => <IliosLoader withHeader variant="section" detail={detail} className="h-full min-h-full bg-slate-50" />;
    const scrollPage = (node: React.ReactNode) => <div className="h-full overflow-y-auto overscroll-contain custom-scrollbar md:p-4 lg:p-0">{node}</div>;

    const renderPage = (page: EmployeePage): React.ReactNode => {
        switch (page) {
            case 'dashboard':
                return <EmployeeDashboard onNavigate={navigate} setPrintItems={setPrintItems} />;
            case 'production':
                return <EmployeeProduction />;
            case 'consignments':
                return scrollPage(<ConsignmentsPage />);
            case 'repairs':
                return scrollPage(<RepairsPage />);
            case 'registry':
                return <EmployeeRegistry setPrintItems={setPrintItems} />;
            case 'customers':
                return <EmployeeCustomers onNavigate={navigate} />;
            case 'collections':
                return <EmployeeCollections setPrintItems={setPrintItems} />;
            case 'inventory':
                return scrollPage(<EmployeeInventory />);
        }
    };

    const keepAlive = KEEP_ALIVE_PAGES.filter((page) => visited.has(page));
    const showKeptAlive = keepAlive.includes(activePage);

    return (
        <AppShell
            activePage={activePage}
            onNavigate={navigate}
            sections={employeeNavSections}
            barItems={STORE_BAR_ITEMS}
            workspaceLabel="Κατάστημα"
            connectivity={connectivity}
        >
            <div className="relative h-full">
                {keepAlive.map((page) => {
                    const visible = showKeptAlive && page === activePage;
                    return (
                        <div key={page} className="h-full" style={visible ? undefined : hiddenPageStyle} aria-hidden={visible ? undefined : true}>
                            {renderPage(page)}
                        </div>
                    );
                })}
                {!showKeptAlive && (
                    <Suspense fallback={loadingView(pageLabel(activePage))}>
                        <div key={activePage} className="h-full">
                            {renderPage(activePage)}
                        </div>
                    </Suspense>
                )}
            </div>
        </AppShell>
    );
}

export default function EmployeeApp(props: Props) {
    return (
        <PriceModeSession>
            <ViewportProvider>
                <StoreWorkspace {...props} />
            </ViewportProvider>
        </PriceModeSession>
    );
}
