import { blogPostRoute } from '@/components/blog/routes';

const route = blogPostRoute('en');

// Only the articles that exist at build time: any other slug is a 404.
export const dynamicParams = false;
export const generateStaticParams = route.generateStaticParams;
export const generateMetadata = route.generateMetadata;

export default route.Page;
