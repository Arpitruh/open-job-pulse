// Public employer career boards. Each request is still subject to robots,
// HTTPS, DNS and rate policies; listing eligibility depends on its location.
const greenhouse = (label: string, slug: string) => ({
  label, adapterType: "GREENHOUSE" as const, sourceUrl: `https://boards-api.greenhouse.io/v1/boards/${slug}/jobs`,
});
const lever = (label: string, slug: string) => ({
  label, adapterType: "LEVER" as const, sourceUrl: `https://api.lever.co/v0/postings/${slug}`,
});
export const INDIA_EMPLOYER_BOARDS = [
  greenhouse("Razorpay", "razorpaysoftwareprivatelimited"),
  greenhouse("Sigmoid", "sigmoid"),
  greenhouse("Smartsheet", "smartsheet"),
  lever("Doxel", "doxel"),
  lever("Acceldata", "acceldata"),
  lever("Smarsh", "smarsh"),
  greenhouse("Cloudflare", "cloudflare"),
  greenhouse("Twilio", "twilio"),
];
export const OTHER_JOB_BOARDS = [
  greenhouse("Stripe", "stripe"),
  { label: "Remote programming jobs", adapterType: "RSS_ATOM" as const, sourceUrl: "https://weworkremotely.com/categories/remote-programming-jobs.rss" },
];
