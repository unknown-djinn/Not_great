import type { RestaurantOption } from "../types";

/** Fixture catalogue for demo and tests. Prices are in paise. */
export const FIXTURE_RESTAURANTS: RestaurantOption[] = [
  { id: "r-spice", name: "Spice Junction", open: true, prepMins: 25, travelMins: 12, capacityPortions: 40, menu: [
    { id: "sj-vthali", name: "Veg Thali", pricePaise: 12000, diet: "veg", category: "main", available: true },
    { id: "sj-pwrap", name: "Paneer Wrap", pricePaise: 9500, diet: "veg", category: "main", available: true },
    { id: "sj-jthali", name: "Jain Thali", pricePaise: 13000, diet: "jain", category: "main", available: true },
    { id: "sj-cbiry", name: "Chicken Biryani", pricePaise: 18000, diet: "non-veg", category: "main", available: true },
    { id: "sj-eggc", name: "Egg Curry Rice", pricePaise: 11000, diet: "non-veg", category: "main", available: true },
    { id: "sj-chai", name: "Masala Chai", pricePaise: 3000, diet: "veg", category: "beverage", available: true },
    { id: "sj-gj", name: "Gulab Jamun", pricePaise: 5000, diet: "veg", category: "dessert", available: true },
  ] },
  { id: "r-tiffin", name: "Tiffin Tales", open: true, prepMins: 18, travelMins: 9, capacityPortions: 30, menu: [
    { id: "tt-meals", name: "Veg Meals", pricePaise: 9000, diet: "veg", category: "main", available: true },
    { id: "tt-paratha", name: "Aloo Paratha Combo", pricePaise: 8500, diet: "veg", category: "main", available: true },
    { id: "tt-jmeal", name: "Jain Meal", pricePaise: 11000, diet: "jain", category: "main", available: true },
    { id: "tt-eggroll", name: "Egg Roll", pricePaise: 9500, diet: "non-veg", category: "main", available: true },
    { id: "tt-protein", name: "Boiled Egg Pack (2)", pricePaise: 3500, diet: "non-veg", category: "add-on", available: true },
    { id: "tt-sprouts", name: "Sprouts Bowl", pricePaise: 6000, diet: "veg", category: "add-on", available: true },
  ] },
  { id: "r-biryani", name: "Biryani Bhai", open: true, prepMins: 30, travelMins: 15, capacityPortions: 60, menu: [
    { id: "bb-vbiry", name: "Veg Biryani", pricePaise: 13000, diet: "veg", category: "main", available: true },
    { id: "bb-cbiry", name: "Chicken Biryani", pricePaise: 16000, diet: "non-veg", category: "main", available: true },
    { id: "bb-cbiry-m", name: "Mini Chicken Biryani", pricePaise: 12000, diet: "non-veg", category: "main", available: true },
    { id: "bb-raita", name: "Raita", pricePaise: 3000, diet: "veg", category: "add-on", available: true },
  ] },
  { id: "r-late", name: "Late Cafe", open: false, prepMins: 15, travelMins: 6, capacityPortions: 20, menu: [
    { id: "lc-sand", name: "Club Sandwich", pricePaise: 10000, diet: "veg", category: "main", available: true },
  ] },
];

export const FIXTURE_ADDRESSES = [{ addressId: "addr-hostel-gate", label: "Campus main gate", area: "Demo Campus" }]; // no coordinates, as in the real tool
export const FIXTURE_ORDERS = [{ orderId: "demo-1001", status: "DELIVERED", restaurant: "Tiffin Tales", totalPaise: 14500, placedAt: "2026-12-01T13:05:00+05:30" }];
