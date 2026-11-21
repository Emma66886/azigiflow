import {
  Bus,
  HeartHandshake,
  House,
  KeyRound,
  type LucideIcon,
  MonitorSmartphone,
  ShieldCheck,
  Sparkles,
  Stethoscope,
  Users,
  FileText,
} from 'lucide-react';
import type { GoalCategory } from './types';

export interface CategoryStyle {
  label: string;
  icon: LucideIcon;
  /** Background of the cover tile. */
  tint: string;
  /** Text and icon colour on the tint. */
  ink: string;
  /** A deeper shade used for decorative shapes on the cover. */
  shape: string;
}

export const CATEGORIES: Record<GoalCategory, CategoryStyle> = {
  home_safety: {
    label: 'Home safety',
    icon: ShieldCheck,
    tint: '#f6dcd3',
    ink: '#7c2d1c',
    shape: '#eebfaf',
  },
  health_appointments: {
    label: 'Health visits',
    icon: Stethoscope,
    tint: '#d9e7f2',
    ink: '#1f4a6e',
    shape: '#bcd4e8',
  },
  daily_living: {
    label: 'Daily living',
    icon: House,
    tint: '#f4e7c5',
    ink: '#6e5113',
    shape: '#ead49b',
  },
  transportation: {
    label: 'Getting around',
    icon: Bus,
    tint: '#dde8d6',
    ink: '#33532a',
    shape: '#c3d8b7',
  },
  social_connection: {
    label: 'Staying connected',
    icon: Users,
    tint: '#ecdcec',
    ink: '#5d3060',
    shape: '#dcc0dd',
  },
  technology: {
    label: 'Technology',
    icon: MonitorSmartphone,
    tint: '#dfe1ea',
    ink: '#353d5c',
    shape: '#c6cadb',
  },
  paperwork: {
    label: 'Paperwork',
    icon: FileText,
    tint: '#efe2d6',
    ink: '#5e4128',
    shape: '#e2cbb6',
  },
  housing: { label: 'Housing', icon: KeyRound, tint: '#d8ebe8', ink: '#1e5650', shape: '#b9dbd6' },
  caregiving: {
    label: 'Caregiving',
    icon: HeartHandshake,
    tint: '#f7dde3',
    ink: '#7a2440',
    shape: '#efc1cd',
  },
  other: { label: 'Other', icon: Sparkles, tint: '#ebe6de', ink: '#4a443d', shape: '#dbd3c7' },
};

export const categoryOf = (category: GoalCategory) => CATEGORIES[category] ?? CATEGORIES.other;
