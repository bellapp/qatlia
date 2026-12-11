import { ComparatifView, comparatifPageMetadata } from '@/components/comparatif/ComparatifView';

/* The software comparison in English (French at /comparatif-logiciels-plan-de-coupe). */

export const metadata = comparatifPageMetadata('en');

export default function ComparatifPageEn() {
  return <ComparatifView locale="en" />;
}
