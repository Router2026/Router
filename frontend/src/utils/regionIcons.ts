// A line icon per region, shared by the home page and the trip planner.
import {
  Building2, Droplets, Flower2, Landmark, Leaf, Mountain, Sun, Trees, Waves, Wheat,
  type LucideIcon,
} from 'lucide-react';

export const REGION_ICONS: Record<string, LucideIcon> = {
  'גולן': Mountain, 'גליל עליון': Trees, 'גליל תחתון': Droplets, 'גליל מערבי': Waves, 'ים המלח': Droplets,
  'כרמל': Leaf, 'עמק יזרעאל': Wheat, 'שרון': Flower2,
  'מרכז': Building2, 'ירושלים': Landmark, 'יהודה ושומרון': Mountain,
  'דרום': Sun, 'נגב': Sun, 'ערבה': Sun, 'אילת': Waves,
};
