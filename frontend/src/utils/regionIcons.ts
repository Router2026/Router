// A line icon per region, shared by the home page, the trip planner and the route builder.
import {
  Building2, Droplets, Flower2, Landmark, Leaf, Mountain, Sun, Trees, Waves, Wheat,
  type LucideIcon,
} from 'lucide-react';

export const REGION_ICONS: Record<string, LucideIcon> = {
  // Region names as the regions table holds them
  'רמת הגולן': Mountain, 'אילת והסביבה': Waves, 'חוף והשרון': Waves, 'יהודה': Mountain,
  'ירושלים והסביבה': Landmark, 'מדבר יהודה': Sun, 'נגב מערבי': Sun, 'עמקים והגלבוע': Wheat,
  'שומרון': Mountain, 'שפלה': Wheat,
  // Older / short names still used in fallbacks and saved data
  'גולן': Mountain, 'גליל עליון': Trees, 'גליל תחתון': Droplets, 'גליל מערבי': Waves, 'ים המלח': Droplets,
  'כרמל': Leaf, 'עמק יזרעאל': Wheat, 'שרון': Flower2,
  'מרכז': Building2, 'ירושלים': Landmark, 'יהודה ושומרון': Mountain,
  'דרום': Sun, 'נגב': Sun, 'ערבה': Sun, 'אילת': Waves,
};
