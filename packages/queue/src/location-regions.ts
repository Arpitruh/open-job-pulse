export const REGION_IDS = ["NCR", "BENGALURU", "HYDERABAD", "MUMBAI_PUNE", "CHENNAI", "KOLKATA", "ODISHA"] as const;
export const INDIA_REGIONS = {
  NCR: { label: "Delhi NCR", terms: ["Delhi", "Noida", "Gurugram", "Gurgaon", "Faridabad", "Ghaziabad", "NCR"] },
  BENGALURU: { label: "Bengaluru", terms: ["Bengaluru", "Bangalore"] },
  HYDERABAD: { label: "Hyderabad", terms: ["Hyderabad", "Secunderabad"] },
  MUMBAI_PUNE: { label: "Mumbai / Pune", terms: ["Mumbai", "Bombay", "Pune", "Thane", "Navi Mumbai"] },
  CHENNAI: { label: "Chennai", terms: ["Chennai", "Madras"] },
  KOLKATA: { label: "Kolkata", terms: ["Kolkata", "Calcutta"] },
  ODISHA: { label: "Odisha", terms: ["Odisha", "Orissa", "Bhubaneswar", "Bhubaneshwar", "Cuttack", "Rourkela", "Dhenkanal"] },
};
