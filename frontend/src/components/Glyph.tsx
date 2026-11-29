// Glyph — renders the line icon that stands for an emoji, sized to the surrounding text (1em) and
// colored with it (currentColor). Lets data that still holds emoji (e.g. `icon: '🗺️'`) render as
// the app's line icons: <Glyph e={item.icon} />. Unknown strings render as plain text.
import type { CSSProperties, ReactNode } from 'react';
import {
  Accessibility, AlarmClock, ArrowDown, ArrowLeftRight, ArrowUp, Backpack, Baby, Building2, Cake,
  Calendar, Camera, Car, ChartBar, CircleCheck, CircleHelp, CircleX, Clapperboard, ClipboardList,
  Compass, DoorOpen, Droplet, Droplets, Eye, FileText, Flower2, Folder, Footprints, Frown, Gem, Globe,
  Hand, Handshake, Heart, HeartCrack, Hospital, Hourglass, Image, Inbox, KeyRound, Landmark, Leaf,
  Lightbulb, Link, Lock, LockKeyhole, LockOpen, Mail, Map, MapPin, Medal, MessageCircle, Mountain,
  PartyPopper, Pencil, PenLine, Pin, Play, Plus, Radar, RefreshCw, Rocket, Save, Scale, Search,
  Settings, Shield, ShoppingBasket, Siren, Smartphone, Sparkles, Star, Sun, Sunrise, Tag, Tent,
  ThumbsUp, Trash2, TreeDeciduous, TreePine, TriangleAlert, Trophy, Upload, User, Users, Utensils,
  Video, Waves, Wheat, WifiOff, Zap, type LucideIcon,
} from 'lucide-react';

/** Keys are emoji without the U+FE0F variation selector (see `norm`). */
const GLYPHS: Record<string, LucideIcon> = {
  '📍': MapPin, '📌': Pin, '🗺': Map, '🗾': Map, '🧭': Compass, '🌐': Globe, '🌍': Globe,
  '⏳': Hourglass, '⏰': AlarmClock, '📅': Calendar,
  '⚠': TriangleAlert, '🚨': Siren, '✅': CircleCheck, '❌': CircleX, '🤔': CircleHelp, '😕': Frown,
  '💧': Droplets, '🧂': Droplet, '🌊': Waves, '🏖': Waves,
  '🌳': TreeDeciduous, '🌲': TreePine, '🌿': Leaf, '🌾': Wheat, '🌸': Flower2,
  '⛰': Mountain, '🏔': Mountain, '🏞': Mountain, '🪨': Gem, '🏜': Sun, '🌵': Sun, '🌅': Sunrise,
  '🏛': Landmark, '🕌': Landmark, '🏙': Building2, '🏥': Hospital, '⛺': Tent,
  '❤': Heart, '🤍': Heart, '🙏': Heart, '💔': HeartCrack, '👫': Heart,
  '♿': Accessibility, '👥': Users, '👤': User, '🚶': Footprints, '🥾': Footprints,
  '👨‍👩‍👧‍👦': Baby, '✋': Hand, '🙋': Hand, '👍': ThumbsUp, '🤝': Handshake, '🙌': PartyPopper,
  '✏': Pencil, '✍': PenLine, '📝': FileText, '📋': ClipboardList, '📊': ChartBar,
  '💡': Lightbulb, '✨': Sparkles, '⭐': Star, '🌟': Star, '⚡': Zap, '🎉': PartyPopper, '🎂': Cake,
  '🗑': Trash2, '💾': Save, '📁': Folder, '🔗': Link, '🏷': Tag, '⚙': Settings, '⚖': Scale,
  '🔒': Lock, '🔐': LockKeyhole, '🔓': LockOpen, '🔑': KeyRound, '🛡': Shield, '🚪': DoorOpen,
  '📸': Camera, '📷': Camera, '🖼': Image, '🎥': Video, '🎬': Clapperboard, '▶': Play,
  '🔍': Search, '🔎': Search, '👀': Eye, '👁': Eye, '📡': Radar,
  '➕': Plus, '🔄': RefreshCw, '📤': Upload, '⬆': ArrowUp, '👇': ArrowDown, '↔': ArrowLeftRight,
  '🎒': Backpack, '🧺': ShoppingBasket, '🚀': Rocket, '🚗': Car, '🍽': Utensils,
  '📲': Smartphone, '📴': WifiOff, '📧': Mail, '📬': Mail, '📭': Inbox, '📥': Inbox, '💬': MessageCircle,
  '🥇': Medal, '🥈': Medal, '🥉': Medal, '🏆': Trophy,
};

const norm = (e: string) => e.replace(/️/g, '').trim();

export default function Glyph({ e, size = '1em', color = 'currentColor', strokeWidth = 2, style }: Readonly<{
  /** An emoji (or any text / node — anything that isn't a known emoji is rendered unchanged). */
  e: ReactNode;
  size?: number | string;
  color?: string;
  strokeWidth?: number;
  style?: CSSProperties;
}>) {
  if (typeof e !== 'string') return <>{e}</>;
  const Icon = GLYPHS[norm(e)];
  if (!Icon) return <>{e}</>;
  return <Icon size={size} color={color} strokeWidth={strokeWidth} aria-hidden="true"
    style={{ display: 'inline-block', verticalAlign: '-0.125em', flexShrink: 0, ...style }} />;
}
