export const paymentPlans = [
  { id: "starter_20", name: "20 Applications", amount: 199, credits: 20 },
  { id: "growth_50", name: "50 Applications", amount: 399, credits: 50 }
];

export type PaymentPlan = (typeof paymentPlans)[number];
