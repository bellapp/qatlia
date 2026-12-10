import { ComparatifView, comparatifPageMetadata } from '@/components/comparatif/ComparatifView';

/* The software comparison in Arabic (French at /comparatif-logiciels-plan-de-coupe). */

export const metadata = comparatifPageMetadata('ar');

export default function ComparatifPageAr() {
  return <ComparatifView locale="ar" />;
}
