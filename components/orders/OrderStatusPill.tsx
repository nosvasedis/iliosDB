import React from 'react';
import { CheckCircle, Clock, Package, PackageCheck, Truck, XCircle, type LucideIcon } from 'lucide-react';
import { OrderStatus } from '../../types';
import { getOrderStatusLabel } from '../../features/orders/statusPresentation';
import { StatusPill, type Tone } from '../ui/kit';

const STATUS: Record<OrderStatus, { tone: Tone; icon: LucideIcon }> = {
    [OrderStatus.Pending]: { tone: 'neutral', icon: Clock },
    [OrderStatus.InProduction]: { tone: 'info', icon: Package },
    [OrderStatus.Ready]: { tone: 'success', icon: CheckCircle },
    [OrderStatus.PartiallyDelivered]: { tone: 'warning', icon: PackageCheck },
    [OrderStatus.Delivered]: { tone: 'success', icon: Truck },
    [OrderStatus.Cancelled]: { tone: 'danger', icon: XCircle },
};

/** The state of an order as text, with the shared status colours. */
export function OrderStatusPill({ status, className }: { status: OrderStatus; className?: string }) {
    const { tone, icon } = STATUS[status] ?? STATUS[OrderStatus.Pending];
    return <StatusPill tone={tone} icon={icon} className={className}>{getOrderStatusLabel(status)}</StatusPill>;
}
