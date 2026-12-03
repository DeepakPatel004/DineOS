import bcrypt from 'bcrypt';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runMigrations } from '../src/common/db/migrate.js';
import { createPool, withTransaction } from '../src/common/db/pool.js';
import { loadEnv } from '../src/config/env.js';

const __filename = fileURLToPath(import.meta.url);

export const DEMO_USER_PASSWORD = process.env.SEED_DEMO_PASSWORD || 'DineOS@2026';
export const SUPER_ADMIN_PASSWORD = process.env.SEED_SUPER_ADMIN_PASSWORD || 'SuperAdmin@2026';

export const SEED_BRAND = {
  name: 'Urban Fork',
  code: 'URBAN_FORK',
};

export const SEED_OUTLETS = [
  {
    name: 'Chandigarh',
    code: 'CHD',
    address: 'SCO 42, Sector 17-E, Chandigarh',
  },
  {
    name: 'Mohali',
    code: 'MOH',
    address: 'Phase 3B2, Sector 60, Mohali',
  },
];

export const SEED_CATEGORIES = [
  { name: 'Wood-Fired Pizzas', displayOrder: 1 },
  { name: 'Burgers & Wraps', displayOrder: 2 },
  { name: 'Pastas & Bowls', displayOrder: 3 },
  { name: 'Starters & Sides', displayOrder: 4 },
  { name: 'Beverages & Coffee', displayOrder: 5 },
];

export const SEED_ITEMS = [
  {
    category: 'Wood-Fired Pizzas',
    name: 'Margherita Pizza',
    description: 'San Marzano tomato sauce, fresh mozzarella, and sweet basil on hand-stretched dough.',
    basePrice: '299.00',
    taxRate: '5.00',
    isVeg: true,
    imageUrl: 'https://images.unsplash.com/photo-1574071318508-1cdbab80d002?auto=format&fit=crop&w=800&q=80',
  },
  {
    category: 'Wood-Fired Pizzas',
    name: 'Farmhouse Wood-Fired Pizza',
    description: 'Charred bell peppers, sweet corn, black olives, and melted mozzarella.',
    basePrice: '400.00',
    taxRate: '5.00',
    isVeg: true,
    imageUrl: 'https://images.unsplash.com/photo-1565299624946-b28f40a0ae38?auto=format&fit=crop&w=800&q=80',
  },
  {
    category: 'Wood-Fired Pizzas',
    name: 'Smoked Chicken Pizza',
    description: 'Hickory-smoked pulled chicken, roasted garlic, and mozzarella.',
    basePrice: '450.00',
    taxRate: '5.00',
    isVeg: false,
    imageUrl: 'https://images.unsplash.com/photo-1513104890138-7c749659a591?auto=format&fit=crop&w=800&q=80',
  },
  {
    category: 'Burgers & Wraps',
    name: 'Classic Smash Burger',
    description: 'Seared chicken patty, cheddar-mozzarella melt, house pickles, and toasted brioche.',
    basePrice: '250.00',
    taxRate: '5.00',
    isVeg: false,
    imageUrl: 'https://images.unsplash.com/photo-1568901346375-23c9452c58cd?auto=format&fit=crop&w=800&q=80',
  },
  {
    category: 'Burgers & Wraps',
    name: 'Crispy Paneer Burger',
    description: 'Spiced crispy paneer slab, mint mayo, and crunchy slaw in a brioche bun.',
    basePrice: '240.00',
    taxRate: '5.00',
    isVeg: true,
    imageUrl: 'https://images.unsplash.com/photo-1550547660-d9450f859349?auto=format&fit=crop&w=800&q=80',
  },
  {
    category: 'Burgers & Wraps',
    name: 'Peri Peri Chicken Wrap',
    description: 'Char-grilled peri peri chicken, crisp lettuce, and garlic aioli in a warm tortilla.',
    basePrice: '220.00',
    taxRate: '5.00',
    isVeg: false,
    imageUrl: 'https://images.unsplash.com/photo-1626700051175-6818013e1d4f?auto=format&fit=crop&w=800&q=80',
  },
  {
    category: 'Pastas & Bowls',
    name: 'Arrabbiata Penne Pasta',
    description: 'Slow-simmered spicy tomato garlic sauce tossed with al dente penne and parmesan.',
    basePrice: '310.00',
    taxRate: '5.00',
    isVeg: true,
    imageUrl: 'https://images.unsplash.com/photo-1621996346565-e3dbc646d9a9?auto=format&fit=crop&w=800&q=80',
  },
  {
    category: 'Pastas & Bowls',
    name: 'Creamy Alfredo Fusilli',
    description: 'Silky roasted-garlic cream sauce with herbs and aged cheese.',
    basePrice: '330.00',
    taxRate: '5.00',
    isVeg: true,
    imageUrl: 'https://images.unsplash.com/photo-1645112411341-6c4fd023714a?auto=format&fit=crop&w=800&q=80',
  },
  {
    category: 'Pastas & Bowls',
    name: 'Herb Grilled Chicken Bowl',
    description: 'Herb-marinated chicken over herbed rice with charred veggies and pan jus.',
    basePrice: '380.00',
    taxRate: '5.00',
    isVeg: false,
    imageUrl: 'https://images.unsplash.com/photo-1546069901-ba9599a7e63c?auto=format&fit=crop&w=800&q=80',
  },
  {
    category: 'Starters & Sides',
    name: 'Cheesy Garlic Bread',
    description: 'Oven-baked artisan baguette brushed with herb garlic butter and mozzarella.',
    basePrice: '160.00',
    taxRate: '5.00',
    isVeg: true,
    imageUrl: 'https://images.unsplash.com/photo-1573140401552-3fab0b24306f?auto=format&fit=crop&w=800&q=80',
  },
  {
    category: 'Starters & Sides',
    name: 'Truffle Parmesan Fries',
    description: 'Crispy skin-on fries tossed with truffle oil, sea salt, and grated cheese.',
    basePrice: '180.00',
    taxRate: '5.00',
    isVeg: true,
    imageUrl: 'https://images.unsplash.com/photo-1576107232684-1279f390859f?auto=format&fit=crop&w=800&q=80',
  },
  {
    category: 'Starters & Sides',
    name: 'Crispy Lotus Stem',
    description: 'Wok-tossed crispy lotus stem glazed with sweet chilli and toasted sesame.',
    basePrice: '240.00',
    taxRate: '5.00',
    isVeg: true,
    imageUrl: 'https://images.unsplash.com/photo-1534422298391-e4f8c172dddb?auto=format&fit=crop&w=800&q=80',
  },
  {
    category: 'Beverages & Coffee',
    name: 'Iced Cold Coffee',
    description: 'Double-shot house espresso shaken over ice with chilled creamy milk.',
    basePrice: '150.00',
    taxRate: '5.00',
    isVeg: true,
    imageUrl: 'https://images.unsplash.com/photo-1461023058943-07fcbe16d735?auto=format&fit=crop&w=800&q=80',
  },
  {
    category: 'Beverages & Coffee',
    name: 'Fresh Lime Soda',
    description: 'Freshly squeezed lemon juice with sparkling soda, sweet and salted.',
    basePrice: '110.00',
    taxRate: '5.00',
    isVeg: true,
    imageUrl: 'https://images.unsplash.com/photo-1513558161293-cdaf765ed2fd?auto=format&fit=crop&w=800&q=80',
  },
  {
    category: 'Beverages & Coffee',
    name: 'Sparkling Mineral Water',
    description: 'Chilled 500ml sparkling spring water bottle.',
    basePrice: '60.00',
    taxRate: '5.00',
    isVeg: true,
    imageUrl: 'https://images.unsplash.com/photo-1548839140-29a749e1cf4d?auto=format&fit=crop&w=800&q=80',
  },
  {
    category: 'Wood-Fired Pizzas',
    name: 'Mushroom & Corn Pizza',
    description: 'Roasted button mushrooms, golden sweet corn, and molten mozzarella on thin crust.',
    basePrice: '379.00',
    taxRate: '5.00',
    isVeg: true,
    imageUrl: 'https://images.unsplash.com/photo-1595854341625-f33ee10dbf94?auto=format&fit=crop&w=800&q=80',
  },
  {
    category: 'Wood-Fired Pizzas',
    name: 'Peri-Peri Veg Pizza',
    description: 'Spiced peri-peri peppers, jalapenos, sweet corn, red onion, and mozzarella.',
    basePrice: '419.00',
    taxRate: '5.00',
    isVeg: true,
    imageUrl: 'https://images.unsplash.com/photo-1604382354936-07c5d9983bd3?auto=format&fit=crop&w=800&q=80',
  },
  {
    category: 'Pastas & Bowls',
    name: 'Basil Pesto Pasta',
    description: 'Fresh basil pesto folded into creamy al dente pasta with garlic and mozzarella.',
    basePrice: '349.00',
    taxRate: '5.00',
    isVeg: true,
    imageUrl: 'https://images.unsplash.com/photo-1473093295043-cdd812d0e601?auto=format&fit=crop&w=800&q=80',
  },
  {
    category: 'Pastas & Bowls',
    name: 'Pink Sauce Pasta',
    description: 'Velvety blend of tangy tomato sauce, fresh cream, butter, and melted cheese.',
    basePrice: '339.00',
    taxRate: '5.00',
    isVeg: true,
    imageUrl: 'https://images.unsplash.com/photo-1608219992759-8d74ed8d76eb?auto=format&fit=crop&w=800&q=80',
  },
  {
    category: 'Starters & Sides',
    name: 'Paneer Tikka',
    description: 'Charcoal-roasted cottage cheese marinated with spiced curd, capsicum, and onion.',
    basePrice: '249.00',
    taxRate: '5.00',
    isVeg: true,
    imageUrl: 'https://images.unsplash.com/photo-1567188040759-fb8a883dc6d8?auto=format&fit=crop&w=800&q=80',
  },
  {
    category: 'Starters & Sides',
    name: 'Loaded Nachos',
    description: 'Crisp corn tortilla chips topped with melted cheese, salsa, peppers, and cream.',
    basePrice: '219.00',
    taxRate: '5.00',
    isVeg: true,
    imageUrl: 'https://images.unsplash.com/photo-1513456852971-30c0b8199d4d?auto=format&fit=crop&w=800&q=80',
  },
  {
    category: 'Starters & Sides',
    name: 'Corn Cheese Balls',
    description: 'Golden fried sweet corn and mozzarella bites with roasted garlic seasoning.',
    basePrice: '209.00',
    taxRate: '5.00',
    isVeg: true,
    imageUrl: 'https://images.unsplash.com/photo-1541592106381-b31e9677c0e5?auto=format&fit=crop&w=800&q=80',
  },
  {
    category: 'Beverages & Coffee',
    name: 'Mango Shake',
    description: 'Thick Alphonso mango smoothie blended with cold milk and lightly sweetened.',
    basePrice: '179.00',
    taxRate: '5.00',
    isVeg: true,
    imageUrl: 'https://images.unsplash.com/photo-1546173159-315724a31696?auto=format&fit=crop&w=800&q=80',
  },
  {
    category: 'Beverages & Coffee',
    name: 'Peach Iced Tea',
    description: 'Chilled brewed black tea infused with bright lime and lightly sweetened over ice.',
    basePrice: '129.00',
    taxRate: '5.00',
    isVeg: true,
    imageUrl: 'https://images.unsplash.com/photo-1556679343-c7306c1976bc?auto=format&fit=crop&w=800&q=80',
  },
];

export const SEED_INGREDIENTS = [
  { name: 'Refined Flour', baseUnit: 'g', threshold: '1000.000', chdOpening: '10000.000', mohOpening: '10000.000' },
  { name: 'Mozzarella Cheese', baseUnit: 'g', threshold: '300.000', chdOpening: '1000.000', mohOpening: '1500.000' },
  { name: 'Tomato Sauce', baseUnit: 'g', threshold: '400.000', chdOpening: '5000.000', mohOpening: '5000.000' },
  { name: 'Pizza Dough Ball', baseUnit: 'piece', threshold: '10.000', chdOpening: '50.000', mohOpening: '50.000' },
  { name: 'Fresh Basil', baseUnit: 'g', threshold: '50.000', chdOpening: '300.000', mohOpening: '300.000' },
  { name: 'Bell Peppers', baseUnit: 'g', threshold: '300.000', chdOpening: '2000.000', mohOpening: '2000.000' },
  { name: 'Sweet Corn', baseUnit: 'g', threshold: '300.000', chdOpening: '2000.000', mohOpening: '2000.000' },
  { name: 'Black Olives', baseUnit: 'g', threshold: '150.000', chdOpening: '1000.000', mohOpening: '1000.000' },
  { name: 'Smoked Chicken', baseUnit: 'g', threshold: '400.000', chdOpening: '3000.000', mohOpening: '3000.000' },
  { name: 'Burger Bun', baseUnit: 'piece', threshold: '10.000', chdOpening: '40.000', mohOpening: '40.000' },
  { name: 'Chicken Patty', baseUnit: 'piece', threshold: '10.000', chdOpening: '40.000', mohOpening: '40.000' },
  { name: 'Paneer Slab', baseUnit: 'g', threshold: '400.000', chdOpening: '3000.000', mohOpening: '3000.000' },
  { name: 'Tortilla Wrap', baseUnit: 'piece', threshold: '10.000', chdOpening: '35.000', mohOpening: '35.000' },
  { name: 'Penne Pasta', baseUnit: 'g', threshold: '500.000', chdOpening: '4000.000', mohOpening: '4000.000' },
  { name: 'Alfredo Cream', baseUnit: 'ml', threshold: '400.000', chdOpening: '3000.000', mohOpening: '3000.000' },
  { name: 'Garlic Butter', baseUnit: 'g', threshold: '150.000', chdOpening: '1000.000', mohOpening: '1000.000' },
  { name: 'French Fries', baseUnit: 'g', threshold: '500.000', chdOpening: '5000.000', mohOpening: '5000.000' },
  { name: 'Espresso Shot', baseUnit: 'ml', threshold: '200.000', chdOpening: '2500.000', mohOpening: '2500.000' },
  { name: 'Chilled Milk', baseUnit: 'ml', threshold: '1000.000', chdOpening: '8000.000', mohOpening: '8000.000' },
  { name: 'Lemon Juice', baseUnit: 'ml', threshold: '150.000', chdOpening: '120.000', mohOpening: '1000.000' },
  { name: 'Red Onion', baseUnit: 'g', threshold: '400.000', chdOpening: '1400.000', mohOpening: '1100.000' },
  { name: 'Mushrooms', baseUnit: 'g', threshold: '300.000', chdOpening: '950.000', mohOpening: '780.000' },
  { name: 'Jalapenos', baseUnit: 'g', threshold: '150.000', chdOpening: '520.000', mohOpening: '410.000' },
  { name: 'Basil Pesto', baseUnit: 'g', threshold: '200.000', chdOpening: '640.000', mohOpening: '480.000' },
  { name: 'Tortilla Chips', baseUnit: 'g', threshold: '400.000', chdOpening: '1400.000', mohOpening: '1050.000' },
  { name: 'Brewed Tea Mix', baseUnit: 'ml', threshold: '500.000', chdOpening: '1800.000', mohOpening: '1400.000' },
  { name: 'Alphonso Mango', baseUnit: 'g', threshold: '400.000', chdOpening: '1200.000', mohOpening: '950.000' },
  { name: 'Sugar Syrup', baseUnit: 'ml', threshold: '300.000', chdOpening: '1800.000', mohOpening: '1400.000' },
  { name: 'Lotus Stem', baseUnit: 'g', threshold: '300.000', chdOpening: '1200.000', mohOpening: '1000.000' },
  { name: 'Sweet Chilli Glaze', baseUnit: 'ml', threshold: '200.000', chdOpening: '900.000', mohOpening: '800.000' },
  { name: 'Herb Rice', baseUnit: 'g', threshold: '500.000', chdOpening: '3000.000', mohOpening: '2800.000' },
  { name: 'Club Soda', baseUnit: 'ml', threshold: '600.000', chdOpening: '4000.000', mohOpening: '3500.000' },
  { name: 'Grated Parmesan', baseUnit: 'g', threshold: '150.000', chdOpening: '800.000', mohOpening: '750.000' },
];

export const SEED_RECIPES = [
  {
    itemName: 'Margherita Pizza',
    components: [
      { ingredient: 'Refined Flour', quantity: '200.000' },
      { ingredient: 'Mozzarella Cheese', quantity: '100.000' },
      { ingredient: 'Tomato Sauce', quantity: '80.000' },
    ],
  },
  {
    itemName: 'Farmhouse Wood-Fired Pizza',
    components: [
      { ingredient: 'Refined Flour', quantity: '200.000' },
      { ingredient: 'Mozzarella Cheese', quantity: '100.000' },
      { ingredient: 'Tomato Sauce', quantity: '80.000' },
      { ingredient: 'Bell Peppers', quantity: '60.000' },
      { ingredient: 'Sweet Corn', quantity: '40.000' },
    ],
  },
  {
    itemName: 'Smoked Chicken Pizza',
    components: [
      { ingredient: 'Refined Flour', quantity: '200.000' },
      { ingredient: 'Mozzarella Cheese', quantity: '100.000' },
      { ingredient: 'Tomato Sauce', quantity: '80.000' },
      { ingredient: 'Smoked Chicken', quantity: '90.000' },
    ],
  },
  {
    itemName: 'Classic Smash Burger',
    components: [
      { ingredient: 'Burger Bun', quantity: '1.000' },
      { ingredient: 'Chicken Patty', quantity: '1.000' },
      { ingredient: 'Mozzarella Cheese', quantity: '30.000' },
    ],
  },
  {
    itemName: 'Crispy Paneer Burger',
    components: [
      { ingredient: 'Burger Bun', quantity: '1.000' },
      { ingredient: 'Paneer Slab', quantity: '120.000' },
    ],
  },
  {
    itemName: 'Arrabbiata Penne Pasta',
    components: [
      { ingredient: 'Penne Pasta', quantity: '150.000' },
      { ingredient: 'Tomato Sauce', quantity: '100.000' },
      { ingredient: 'Mozzarella Cheese', quantity: '20.000' },
    ],
  },
  {
    itemName: 'Cheesy Garlic Bread',
    components: [
      { ingredient: 'Garlic Butter', quantity: '40.000' },
      { ingredient: 'Mozzarella Cheese', quantity: '60.000' },
    ],
  },
  {
    itemName: 'Iced Cold Coffee',
    components: [
      { ingredient: 'Espresso Shot', quantity: '60.000' },
      { ingredient: 'Chilled Milk', quantity: '200.000' },
    ],
  },
  {
    itemName: 'Mushroom & Corn Pizza',
    components: [
      { ingredient: 'Refined Flour', quantity: '200.000' },
      { ingredient: 'Mozzarella Cheese', quantity: '100.000' },
      { ingredient: 'Tomato Sauce', quantity: '80.000' },
      { ingredient: 'Mushrooms', quantity: '60.000' },
      { ingredient: 'Sweet Corn', quantity: '50.000' },
    ],
  },
  {
    itemName: 'Peri-Peri Veg Pizza',
    components: [
      { ingredient: 'Refined Flour', quantity: '200.000' },
      { ingredient: 'Mozzarella Cheese', quantity: '100.000' },
      { ingredient: 'Tomato Sauce', quantity: '80.000' },
      { ingredient: 'Bell Peppers', quantity: '40.000' },
      { ingredient: 'Red Onion', quantity: '35.000' },
      { ingredient: 'Jalapenos', quantity: '25.000' },
    ],
  },
  {
    itemName: 'Basil Pesto Pasta',
    components: [
      { ingredient: 'Penne Pasta', quantity: '150.000' },
      { ingredient: 'Basil Pesto', quantity: '55.000' },
      { ingredient: 'Alfredo Cream', quantity: '45.000' },
      { ingredient: 'Mozzarella Cheese', quantity: '35.000' },
    ],
  },
  {
    itemName: 'Pink Sauce Pasta',
    components: [
      { ingredient: 'Penne Pasta', quantity: '150.000' },
      { ingredient: 'Tomato Sauce', quantity: '75.000' },
      { ingredient: 'Alfredo Cream', quantity: '65.000' },
      { ingredient: 'Mozzarella Cheese', quantity: '35.000' },
    ],
  },
  {
    itemName: 'Paneer Tikka',
    components: [
      { ingredient: 'Paneer Slab', quantity: '200.000' },
      { ingredient: 'Bell Peppers', quantity: '30.000' },
      { ingredient: 'Red Onion', quantity: '30.000' },
    ],
  },
  {
    itemName: 'Loaded Nachos',
    components: [
      { ingredient: 'Tortilla Chips', quantity: '140.000' },
      { ingredient: 'Mozzarella Cheese', quantity: '70.000' },
      { ingredient: 'Tomato Sauce', quantity: '60.000' },
      { ingredient: 'Jalapenos', quantity: '15.000' },
    ],
  },
  {
    itemName: 'Corn Cheese Balls',
    components: [
      { ingredient: 'Sweet Corn', quantity: '80.000' },
      { ingredient: 'Mozzarella Cheese', quantity: '90.000' },
      { ingredient: 'Refined Flour', quantity: '40.000' },
    ],
  },
  {
    itemName: 'Mango Shake',
    components: [
      { ingredient: 'Chilled Milk', quantity: '200.000' },
      { ingredient: 'Alphonso Mango', quantity: '100.000' },
      { ingredient: 'Sugar Syrup', quantity: '20.000' },
    ],
  },
  {
    itemName: 'Peach Iced Tea',
    components: [
      { ingredient: 'Brewed Tea Mix', quantity: '220.000' },
      { ingredient: 'Sugar Syrup', quantity: '20.000' },
      { ingredient: 'Lemon Juice', quantity: '10.000' },
    ],
  },
  {
    itemName: 'Peri Peri Chicken Wrap',
    components: [
      { ingredient: 'Tortilla Wrap', quantity: '1.000' },
      { ingredient: 'Smoked Chicken', quantity: '100.000' },
      { ingredient: 'Bell Peppers', quantity: '40.000' },
      { ingredient: 'Red Onion', quantity: '30.000' },
    ],
  },
  {
    itemName: 'Creamy Alfredo Fusilli',
    components: [
      { ingredient: 'Penne Pasta', quantity: '150.000' },
      { ingredient: 'Alfredo Cream', quantity: '90.000' },
      { ingredient: 'Garlic Butter', quantity: '20.000' },
      { ingredient: 'Grated Parmesan', quantity: '25.000' },
    ],
  },
  {
    itemName: 'Herb Grilled Chicken Bowl',
    components: [
      { ingredient: 'Herb Rice', quantity: '180.000' },
      { ingredient: 'Smoked Chicken', quantity: '120.000' },
      { ingredient: 'Bell Peppers', quantity: '50.000' },
      { ingredient: 'Sweet Corn', quantity: '40.000' },
    ],
  },
  {
    itemName: 'Truffle Parmesan Fries',
    components: [
      { ingredient: 'French Fries', quantity: '180.000' },
      { ingredient: 'Garlic Butter', quantity: '25.000' },
      { ingredient: 'Grated Parmesan', quantity: '20.000' },
    ],
  },
  {
    itemName: 'Crispy Lotus Stem',
    components: [
      { ingredient: 'Lotus Stem', quantity: '150.000' },
      { ingredient: 'Sweet Chilli Glaze', quantity: '45.000' },
      { ingredient: 'Bell Peppers', quantity: '30.000' },
    ],
  },
  {
    itemName: 'Fresh Lime Soda',
    components: [
      { ingredient: 'Lemon Juice', quantity: '25.000' },
      { ingredient: 'Sugar Syrup', quantity: '20.000' },
      { ingredient: 'Club Soda', quantity: '200.000' },
    ],
  },
];

const TABLES_TEMPLATE = [
  { tableNumber: 'T01', floorName: 'Main Hall', seatingCapacity: 2, shape: 'round', posX: 140, posY: 140, width: 100, height: 100 },
  { tableNumber: 'T02', floorName: 'Main Hall', seatingCapacity: 4, shape: 'square', posX: 340, posY: 140, width: 108, height: 98 },
  { tableNumber: 'T03', floorName: 'Main Hall', seatingCapacity: 4, shape: 'booth', posX: 550, posY: 140, width: 124, height: 92 },
  { tableNumber: 'T04', floorName: 'Main Hall', seatingCapacity: 4, shape: 'square', posX: 140, posY: 320, width: 108, height: 98 },
  { tableNumber: 'T05', floorName: 'Main Hall', seatingCapacity: 6, shape: 'rectangle', posX: 380, posY: 320, width: 168, height: 94 },
  { tableNumber: 'T06', floorName: 'Patio', seatingCapacity: 2, shape: 'round', posX: 140, posY: 140, width: 100, height: 100 },
  { tableNumber: 'T07', floorName: 'Patio', seatingCapacity: 4, shape: 'square', posX: 340, posY: 140, width: 108, height: 98 },
  { tableNumber: 'T08', floorName: 'Patio', seatingCapacity: 8, shape: 'rectangle', posX: 580, posY: 140, width: 168, height: 94 },
];

export async function resetDatabase(pool) {
  await pool.query(`
    DROP SCHEMA public CASCADE;
    CREATE SCHEMA public;
    GRANT ALL ON SCHEMA public TO CURRENT_USER;
  `);
}

export async function seedDatabase(pool, { bcryptRounds = 10 } = {}) {
  const passwordHash = await bcrypt.hash(DEMO_USER_PASSWORD, bcryptRounds);
  const superAdminPasswordHash = await bcrypt.hash(SUPER_ADMIN_PASSWORD, bcryptRounds);

  return withTransaction(pool, async (client) => {
    // 1. Brand
    const { rows: [brand] } = await client.query(
      `INSERT INTO brand (name, code)
       VALUES ($1, $2)
       ON CONFLICT (code) DO UPDATE SET name = EXCLUDED.name
       RETURNING id, name, code`,
      [SEED_BRAND.name, SEED_BRAND.code]
    );

    // 2. Outlets (batched)
    const { rows: outletRows } = await client.query(
      `INSERT INTO outlet (brand_id, name, code, address)
       SELECT $1, u.name, u.code, u.address
       FROM UNNEST($2::text[], $3::text[], $4::text[]) AS u(name, code, address)
       ON CONFLICT (brand_id, code) DO UPDATE
         SET name = EXCLUDED.name, address = EXCLUDED.address
       RETURNING id, name, code`,
      [
        brand.id,
        SEED_OUTLETS.map((o) => o.name),
        SEED_OUTLETS.map((o) => o.code),
        SEED_OUTLETS.map((o) => o.address),
      ]
    );
    const outletByCode = new Map(outletRows.map((r) => [r.code, r]));
    const chd = outletByCode.get('CHD');
    const moh = outletByCode.get('MOH');

    // 3. Users & outlet assignments (5 core users)
    const pinHashes = {
      '1111': await bcrypt.hash('1111', bcryptRounds),
      '2222': await bcrypt.hash('2222', bcryptRounds),
      '3333': await bcrypt.hash('3333', bcryptRounds),
      '4444': await bcrypt.hash('4444', bcryptRounds),
    };

    const usersSpec = [
      {
        email: 'superadmin@urbanfork.in',
        fullName: 'System Super Admin',
        role: 'SUPER_ADMIN',
        passwordHash: superAdminPasswordHash,
        pinHash: null,
        outlets: [chd.id, moh.id],
      },
      {
        email: 'admin@urbanfork.in',
        fullName: 'Aarav Mehta (Brand Admin)',
        role: 'BRAND_ADMIN',
        passwordHash,
        pinHash: null,
        outlets: [chd.id, moh.id],
      },
      {
        email: 'staff.chd@urbanfork.in',
        fullName: 'Riya Sharma (Chandigarh POS)',
        role: 'OUTLET_STAFF',
        passwordHash,
        pinHash: pinHashes['1111'],
        outlets: [chd.id],
      },
      {
        email: 'kitchen.chd@urbanfork.in',
        fullName: 'Vikram Singh (Chandigarh Kitchen)',
        role: 'KITCHEN_STAFF',
        passwordHash,
        pinHash: pinHashes['2222'],
        outlets: [chd.id],
      },
      {
        email: 'staff.moh@urbanfork.in',
        fullName: 'Kabir Gill (Mohali POS)',
        role: 'OUTLET_STAFF',
        passwordHash,
        pinHash: pinHashes['3333'],
        outlets: [moh.id],
      },
      {
        email: 'kitchen.moh@urbanfork.in',
        fullName: 'Simran Kaur (Mohali Kitchen)',
        role: 'KITCHEN_STAFF',
        passwordHash,
        pinHash: pinHashes['4444'],
        outlets: [moh.id],
      },
    ];

    const { rows: existingUsers } = await client.query(
      'SELECT id, LOWER(email) AS email FROM app_user WHERE LOWER(email) = ANY($1::text[])',
      [usersSpec.map((u) => u.email.toLowerCase())]
    );
    const existingUserMap = new Map(existingUsers.map((r) => [r.email, r.id]));

    const userIdByEmail = new Map();
    const toInsert = usersSpec.filter((u) => !existingUserMap.has(u.email.toLowerCase()));
    const toUpdate = usersSpec.filter((u) => existingUserMap.has(u.email.toLowerCase()));

    if (toInsert.length > 0) {
      const { rows: insertedUsers } = await client.query(
        `INSERT INTO app_user (brand_id, email, password_hash, full_name, role, pin_hash)
         SELECT $1, u.email, u.password_hash, u.full_name, u.role, u.pin_hash
         FROM UNNEST($2::text[], $3::text[], $4::text[], $5::text[], $6::text[]) AS u(email, password_hash, full_name, role, pin_hash)
         RETURNING id, LOWER(email) AS email`,
        [
          brand.id,
          toInsert.map((u) => u.email),
          toInsert.map((u) => u.passwordHash),
          toInsert.map((u) => u.fullName),
          toInsert.map((u) => u.role),
          toInsert.map((u) => u.pinHash),
        ]
      );
      for (const r of insertedUsers) userIdByEmail.set(r.email, r.id);
    }

    if (toUpdate.length > 0) {
      await client.query(
        `UPDATE app_user a
         SET full_name = u.full_name,
             role = u.role,
             password_hash = u.password_hash,
             pin_hash = u.pin_hash,
             is_active = TRUE
         FROM UNNEST($1::uuid[], $2::text[], $3::text[], $4::text[], $5::text[]) AS u(id, password_hash, full_name, role, pin_hash)
         WHERE a.id = u.id`,
        [
          toUpdate.map((u) => existingUserMap.get(u.email.toLowerCase())),
          toUpdate.map((u) => u.passwordHash),
          toUpdate.map((u) => u.fullName),
          toUpdate.map((u) => u.role),
          toUpdate.map((u) => u.pinHash),
        ]
      );
      for (const u of toUpdate) {
        userIdByEmail.set(u.email.toLowerCase(), existingUserMap.get(u.email.toLowerCase()));
      }
    }

    const adminUserId = userIdByEmail.get('admin@urbanfork.in');
    const allUserIds = Array.from(userIdByEmail.values());
    const uoUserIds = [];
    const uoOutletIds = [];
    for (const u of usersSpec) {
      const uid = userIdByEmail.get(u.email.toLowerCase());
      for (const oid of u.outlets) {
        uoUserIds.push(uid);
        uoOutletIds.push(oid);
      }
    }
    await client.query('DELETE FROM user_outlet WHERE user_id = ANY($1::uuid[])', [allUserIds]);
    await client.query(
      `INSERT INTO user_outlet (user_id, outlet_id)
       SELECT u.user_id, u.outlet_id
       FROM UNNEST($1::uuid[], $2::uuid[]) AS u(user_id, outlet_id)
       ON CONFLICT DO NOTHING`,
      [uoUserIds, uoOutletIds]
    );

    // 4. Dining tables (16 total, batched)
    const tableOutletIds = [];
    const tableNumbers = [];
    const tableFloors = [];
    const tableCaps = [];
    const tableShapes = [];
    const tablePosX = [];
    const tablePosY = [];
    const tableWidths = [];
    const tableHeights = [];
    for (const outlet of [chd, moh]) {
      for (const tbl of TABLES_TEMPLATE) {
        tableOutletIds.push(outlet.id);
        tableNumbers.push(tbl.tableNumber);
        tableFloors.push(tbl.floorName);
        tableCaps.push(tbl.seatingCapacity);
        tableShapes.push(tbl.shape);
        tablePosX.push(tbl.posX);
        tablePosY.push(tbl.posY);
        tableWidths.push(tbl.width);
        tableHeights.push(tbl.height);
      }
    }
    await client.query(
      `INSERT INTO dining_table (
         outlet_id, table_number, floor_name, seating_capacity, shape, pos_x, pos_y, width, height
       )
       SELECT u.outlet_id, u.table_number, u.floor_name, u.seating_capacity, u.shape, u.pos_x, u.pos_y, u.width, u.height
       FROM UNNEST(
         $1::uuid[], $2::text[], $3::text[], $4::int[], $5::text[], $6::int[], $7::int[], $8::int[], $9::int[]
       ) AS u(outlet_id, table_number, floor_name, seating_capacity, shape, pos_x, pos_y, width, height)
       ON CONFLICT (outlet_id, floor_name, table_number) DO UPDATE
         SET seating_capacity = EXCLUDED.seating_capacity,
             shape = EXCLUDED.shape,
             pos_x = CASE WHEN dining_table.pos_x = 0 AND dining_table.pos_y = 0 THEN EXCLUDED.pos_x ELSE dining_table.pos_x END,
             pos_y = CASE WHEN dining_table.pos_x = 0 AND dining_table.pos_y = 0 THEN EXCLUDED.pos_y ELSE dining_table.pos_y END,
             width = EXCLUDED.width,
             height = EXCLUDED.height`,
      [tableOutletIds, tableNumbers, tableFloors, tableCaps, tableShapes, tablePosX, tablePosY, tableWidths, tableHeights]
    );

    // 5. Menu categories (5, batched)
    const { rows: categoryRows } = await client.query(
      `INSERT INTO menu_category (brand_id, name, display_order)
       SELECT $1, u.name, u.display_order
       FROM UNNEST($2::text[], $3::int[]) AS u(name, display_order)
       ON CONFLICT (brand_id, name) DO UPDATE SET display_order = EXCLUDED.display_order
       RETURNING id, name`,
      [
        brand.id,
        SEED_CATEGORIES.map((c) => c.name),
        SEED_CATEGORIES.map((c) => c.displayOrder),
      ]
    );
    const categoryByName = new Map(categoryRows.map((r) => [r.name, r.id]));

    // 6. Menu items (15, batched) & outlet availability (30, batched)
    const { rows: itemRows } = await client.query(
      `INSERT INTO menu_item (
         brand_id, category_id, name, description, base_price, tax_rate, image_url, is_veg
       )
       SELECT $1, u.category_id, u.name, u.description, u.base_price, u.tax_rate, u.image_url, u.is_veg
       FROM UNNEST(
         $2::uuid[], $3::text[], $4::text[], $5::numeric[], $6::numeric[], $7::text[], $8::boolean[]
       ) AS u(category_id, name, description, base_price, tax_rate, image_url, is_veg)
       ON CONFLICT (brand_id, name) DO UPDATE
         SET category_id = EXCLUDED.category_id,
             description = EXCLUDED.description,
             base_price = EXCLUDED.base_price,
             tax_rate = EXCLUDED.tax_rate,
             image_url = EXCLUDED.image_url,
             is_veg = EXCLUDED.is_veg
       RETURNING id, name`,
      [
        brand.id,
        SEED_ITEMS.map((i) => categoryByName.get(i.category)),
        SEED_ITEMS.map((i) => i.name),
        SEED_ITEMS.map((i) => i.description),
        SEED_ITEMS.map((i) => i.basePrice),
        SEED_ITEMS.map((i) => i.taxRate),
        SEED_ITEMS.map((i) => i.imageUrl),
        SEED_ITEMS.map((i) => i.isVeg),
      ]
    );
    const itemByName = new Map(itemRows.map((r) => [r.name, r.id]));

    const availOutletIds = [];
    const availItemIds = [];
    const availFlags = [];
    for (const item of SEED_ITEMS) {
      const itemId = itemByName.get(item.name);
      availOutletIds.push(chd.id, moh.id);
      availItemIds.push(itemId, itemId);
      availFlags.push(true, item.name !== 'Crispy Lotus Stem');
    }
    await client.query(
      `INSERT INTO outlet_item_availability (outlet_id, menu_item_id, brand_id, is_available)
       SELECT u.outlet_id, u.menu_item_id, $1, u.is_available
       FROM UNNEST($2::uuid[], $3::uuid[], $4::boolean[]) AS u(outlet_id, menu_item_id, is_available)
       ON CONFLICT (outlet_id, menu_item_id) DO UPDATE SET is_available = EXCLUDED.is_available`,
      [brand.id, availOutletIds, availItemIds, availFlags]
    );

    // 7. Ingredients (20, batched) & opening stock per outlet (batched)
    const { rows: ingRows } = await client.query(
      `INSERT INTO ingredient (brand_id, name, base_unit, low_stock_threshold)
       SELECT $1, u.name, u.base_unit, u.threshold
       FROM UNNEST($2::text[], $3::text[], $4::numeric[]) AS u(name, base_unit, threshold)
       ON CONFLICT (brand_id, name) DO UPDATE
         SET base_unit = EXCLUDED.base_unit, low_stock_threshold = EXCLUDED.low_stock_threshold
       RETURNING id, name`,
      [
        brand.id,
        SEED_INGREDIENTS.map((i) => i.name),
        SEED_INGREDIENTS.map((i) => i.baseUnit),
        SEED_INGREDIENTS.map((i) => i.threshold),
      ]
    );
    const ingredientByName = new Map(ingRows.map((r) => [r.name, r.id]));

    const movOutletIds = [];
    const movIngIds = [];
    const movQtys = [];
    for (const ing of SEED_INGREDIENTS) {
      const ingId = ingredientByName.get(ing.name);
      movOutletIds.push(chd.id, moh.id);
      movIngIds.push(ingId, ingId);
      movQtys.push(ing.chdOpening, ing.mohOpening);
    }
    await client.query(
      `INSERT INTO inventory_movement (
         outlet_id, ingredient_id, movement_type, quantity_delta, reason, created_by
       )
       SELECT u.outlet_id, u.ingredient_id, 'OPENING', u.qty, 'Initial opening stock seed', $1
       FROM UNNEST($2::uuid[], $3::uuid[], $4::numeric[]) AS u(outlet_id, ingredient_id, qty)
       WHERE NOT EXISTS (
         SELECT 1 FROM inventory_movement im
         WHERE im.outlet_id = u.outlet_id AND im.ingredient_id = u.ingredient_id
       )`,
      [adminUserId, movOutletIds, movIngIds, movQtys]
    );

    // 8. Recipes (8 items, batched)
    const recItemIds = [];
    const recIngIds = [];
    const recQtys = [];
    for (const recipe of SEED_RECIPES) {
      const itemId = itemByName.get(recipe.itemName);
      for (const comp of recipe.components) {
        recItemIds.push(itemId);
        recIngIds.push(ingredientByName.get(comp.ingredient));
        recQtys.push(comp.quantity);
      }
    }
    await client.query(
      `INSERT INTO recipe_component (brand_id, menu_item_id, ingredient_id, quantity_per_unit)
       SELECT $1, u.menu_item_id, u.ingredient_id, u.qty
       FROM UNNEST($2::uuid[], $3::uuid[], $4::numeric[]) AS u(menu_item_id, ingredient_id, qty)
       ON CONFLICT (menu_item_id, ingredient_id) DO UPDATE
         SET quantity_per_unit = EXCLUDED.quantity_per_unit`,
      [brand.id, recItemIds, recIngIds, recQtys]
    );

    return {
      brandId: brand.id,
      outlets: { CHD: chd.id, MOH: moh.id },
      userCount: usersSpec.length,
      tableCount: TABLES_TEMPLATE.length * 2,
      categoryCount: SEED_CATEGORIES.length,
      itemCount: SEED_ITEMS.length,
      ingredientCount: SEED_INGREDIENTS.length,
      recipeItemCount: SEED_RECIPES.length,
    };
  });
}

async function main() {
  const shouldReset = process.argv.includes('--reset');
  const env = loadEnv();

  if (shouldReset && env.isProduction) {
    throw new Error('Refusing to run --reset in production environment.');
  }

  const pool = createPool({
    databaseUrl: env.databaseUrl,
    dbSsl: env.dbSsl,
  });

  try {
    if (shouldReset) {
      console.log('Resetting database schema...');
      await resetDatabase(pool);
      const applied = await runMigrations(pool);
      console.log(`Applied ${applied.length} migration(s): ${applied.join(', ')}`);
    }
    const summary = await seedDatabase(pool);
    console.log('Seed completed:', summary);
  } finally {
    await pool.end();
  }
}

const isDirectExecution =
  process.argv[1] && path.resolve(process.argv[1]) === __filename;

if (isDirectExecution) {
  main().catch((err) => {
    console.error('[SEED_ERROR]', err.message);
    process.exit(1);
  });
}
