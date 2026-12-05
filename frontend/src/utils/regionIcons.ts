// A line icon per region, shared by the home page, the trip planner and the route builder.
// Keyed by the region's Hebrew name as stored in the regions table; the older short names are
// kept for the trip planner's offline fallback list.
import {
  Building2, Droplets, Fish, Flower2, Grape, Landmark, Leaf, Mountain, Sailboat, Sprout, Sun, Sunset,
  TreePine, Trees, Waves, Wheat,
  type LucideIcon,
} from 'lucide-react';

export const REGION_ICONS: Record<string, LucideIcon> = {
  // Current region names (regions table)
  'רמת הגולן': Mountain, 'גליל עליון': Trees, 'גליל תחתון': Droplets, 'גליל מערבי': Waves,
  'כרמל': Leaf, 'עמקים והגלבוע': Wheat, 'חוף והשרון': Sailboat, 'שומרון': TreePine, 'שפלה': Sprout,
  'ירושלים והסביבה': Landmark, 'יהודה': Grape, 'מדבר יהודה': Sunset, 'נגב': Sun, 'נגב מערבי': Flower2,
  'אילת והסביבה': Fish,
  // Older short names
  'גולן': Mountain, 'ים המלח': Droplets, 'עמק יזרעאל': Wheat, 'שרון': Flower2,
  'מרכז': Building2, 'ירושלים': Landmark, 'יהודה ושומרון': Mountain,
  'דרום': Sun, 'ערבה': Sun, 'אילת': Waves,
};
