import { pathToFileURL } from 'node:url';
import { createCoolifyRuntime } from '../services/coolifyRuntime.js';

// Opt-in only. No account, order or grower inventory is created by this script.
// Prices are in paise per displayed pack.
const produce = [
  ['Strawberries', 'Fruit', '200 g', 14900, 8, 'A punnet of strawberries for fruit bowls, smoothies or dessert.'],
  ['Sweet basil', 'Herbs', '50 g', 3900, 12, 'Fragrant basil leaves for pesto, sauces and salads.'],
  ['Cucumber', 'Vegetables', '500 g', 4500, 16, 'Crisp cucumbers for salads, sandwiches and raita.'],
  ['Baby spinach', 'Leafy greens', '200 g', 6500, 10, 'Tender leaves for a quick stir-fry or a salad.'],
  ['Bell pepper', 'Vegetables', '250 g', 7900, 15, 'Crunchy capsicum for roasting, grilling or slicing into salads.'],
  ['Coriander', 'Herbs', '100 g', 2500, 18, 'Fresh coriander leaves and stems for chutneys and garnishes.'],
  ['Bok choy', 'Leafy greens', '250 g', 11900, 9, 'Mild leaves and crisp stems for soups and stir-fries.'],
  ['Fenugreek', 'Leafy greens', '1 bunch', 3500, 10, 'Methi leaves for flatbreads, curries and dal.'],
  ['Kale', 'Leafy greens', '150 g', 9900, 10, 'Curly greens for salads, soups or baked chips.'],
  ['Arugula', 'Leafy greens', '100 g', 10900, 6, 'Peppery rocket leaves for salads and sandwiches.'],
];

export async function seedMarketPreviews(pool) {
  const { rowCount } = await pool.query(`
    INSERT INTO hygrow_market_previews (name, category, unit, price_paise, quantity, description, listed_at)
    SELECT value->>0, value->>1, value->>2, (value->>3)::integer, (value->>4)::integer,
           value->>5, now() - ordinality * interval '1 second'
    FROM jsonb_array_elements($1::jsonb) WITH ORDINALITY
    ON CONFLICT (name) DO NOTHING`, [JSON.stringify(produce)]);
  return rowCount;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const runtime = createCoolifyRuntime();
  try {
    console.log('New marketplace previews:', await seedMarketPreviews(runtime.pool));
  } catch {
    console.error('Preview seed failed. Verify that the marketplace schema has been deployed.');
    process.exitCode = 1;
  } finally {
    await runtime.close();
  }
}
