import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const distDir = path.resolve(__dirname, '../dist');
const indexPath = path.join(distDir, 'index.html');

if (!fs.existsSync(indexPath)) {
  console.error('prerender-routes: dist/index.html not found, skipping');
  process.exit(0);
}

const baseHtml = fs.readFileSync(indexPath, 'utf8');

const ROUTES = [
  { route: 'about', title: 'About Us — OneTutor' },
  { route: 'about-us', title: 'About Us — OneTutor' },
  { route: 'student/about', title: 'About Us — OneTutor' },
  { route: 'contact', title: 'Contact Us — OneTutor' },
  { route: 'contact-us', title: 'Contact Us — OneTutor' },
  { route: 'student/courses', title: 'Explore Courses — OneTutor' },
  { route: 'student/live-classes', title: 'Live Classes — OneTutor' },
  { route: 'help-center', title: 'Help Center & FAQ — OneTutor' },
  { route: 'privacy-policy', title: 'Privacy Policy — OneTutor' },
  { route: 'terms-of-service', title: 'Terms of Service — OneTutor' },
  { route: 'careers', title: 'Careers — OneTutor' },
  { route: 'blog', title: 'Blog — OneTutor' },
  { route: 'teach', title: 'Teach on OneTutor — OneTutor' },
  { route: 'teach-on-onetutor', title: 'Teach on OneTutor — OneTutor' },
  { route: 'system-status', title: 'System Status — OneTutor' },
  { route: 'login', title: 'Sign In — OneTutor' },
  { route: 'register', title: 'Sign Up — OneTutor' },
  { route: 'forgot-password', title: 'Reset Password — OneTutor' },
  // Admin routes without a dynamic (:id) segment — those can't be enumerated statically.
  { route: 'admin', title: 'Dashboard · OneTutor Admin' },
  { route: 'admin/courses', title: 'Courses · OneTutor Admin' },
  { route: 'admin/courses/create', title: 'Create Course · OneTutor Admin' },
  { route: 'admin/batches', title: 'Batches · OneTutor Admin' },
  { route: 'admin/categories', title: 'Categories · OneTutor Admin' },
  { route: 'admin/students', title: 'Students · OneTutor Admin' },
  { route: 'admin/admins', title: 'Administrators · OneTutor Admin' },
  { route: 'admin/media', title: 'Media · OneTutor Admin' },
  { route: 'admin/live-sessions', title: 'Live Sessions · OneTutor Admin' },
  { route: 'admin/assessments', title: 'Assessments · OneTutor Admin' },
  { route: 'admin/enrollments', title: 'Enrollments · OneTutor Admin' },
  { route: 'admin/progress', title: 'Progress Tracking · OneTutor Admin' },
  { route: 'admin/audit-logs', title: 'Audit Logs · OneTutor Admin' },
  { route: 'admin/banners', title: 'Hero Banners · OneTutor Admin' },
  { route: 'admin/promo-banner', title: 'Promo Banner · OneTutor Admin' },
  { route: 'admin/coupons', title: 'Coupons · OneTutor Admin' },
  { route: 'admin/reviews', title: 'Course Reviews · OneTutor Admin' },
  { route: 'admin/community', title: 'Community · OneTutor Admin' },
  { route: 'admin/doubts', title: 'Doubt Clearance · OneTutor Admin' },
  { route: 'admin/contact-messages', title: 'Support Inquiries · OneTutor Admin' },
  { route: 'admin/notifications', title: 'Notification Center · OneTutor Admin' },
  { route: 'admin/creator-dashboard', title: 'Creator Studio · OneTutor Admin' },
];

for (const { route, title } of ROUTES) {
  const targetDir = path.join(distDir, route);
  fs.mkdirSync(targetDir, { recursive: true });
  const html = baseHtml.replace(/<title>.*?<\/title>/i, `<title>${title}</title>`);
  fs.writeFileSync(path.join(targetDir, 'index.html'), html, 'utf8');
}

console.log(`Generated ${ROUTES.length} static route entry points for HTTP 200 deep-link delivery.`);
