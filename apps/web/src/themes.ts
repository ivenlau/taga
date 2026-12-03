export interface ThemeColors {
  readonly bg: string;
  readonly surface: string;
  readonly surfaceElevated: string;
  readonly input: string;
  readonly border: string;
  readonly borderSoft: string;
  readonly text: string;
  readonly textMuted: string;
  readonly textFaint: string;
  readonly accent: string;
  readonly accentSoft: string;
  readonly ok: string;
  readonly okSoft: string;
  readonly info: string;
  readonly infoSoft: string;
  readonly warn: string;
  readonly warnSoft: string;
  readonly danger: string;
  readonly dangerSoft: string;
  readonly onAccent: string;
}

export interface ThemeDefinition {
  readonly id: string;
  readonly name: string;
  readonly mode: 'light' | 'dark';
  readonly description: string;
  readonly colors: ThemeColors;
}

export const DEFAULT_THEME_ID = 'morandi';

export const THEMES: readonly ThemeDefinition[] = [
  {
    id: 'macaron',
    name: '马卡龙',
    mode: 'light',
    description: '奶油底 + 草莓粉 / 薄荷 / 香芋，甜点感、轻盈活泼',
    colors: {
      bg: '#FBF6F2', surface: '#FFFFFF', surfaceElevated: '#FFFFFF', input: '#F7ECEE',
      border: '#F0DFE3', borderSoft: '#F0DFE3AA', text: '#4A3B44', textMuted: '#92808B', textFaint: '#B5A5AE',
      accent: '#E893A8', accentSoft: '#E893A82E', ok: '#77C4B0', okSoft: '#77C4B02E',
      info: '#B4A7E0', infoSoft: '#B4A7E02E', warn: '#EFC06E', warnSoft: '#EFC06E2E',
      danger: '#E2726F', dangerSoft: '#E2726F2E', onAccent: '#4A3B44',
    },
  },
  {
    id: 'morandi',
    name: '莫兰迪',
    mode: 'light',
    description: '高级灰调、低饱和灰豆沙 / 灰绿 / 雾蓝，克制安静',
    colors: {
      bg: '#F1EEE8', surface: '#FAF8F3', surfaceElevated: '#FFFFFF', input: '#E9E3DA',
      border: '#DDD6CC', borderSoft: '#DDD6CC88', text: '#45423D', textMuted: '#837D74', textFaint: '#A39C92',
      accent: '#A9827B', accentSoft: '#A9827B2E', ok: '#8E9B8C', okSoft: '#8E9B8C2E',
      info: '#7E8CA0', infoSoft: '#7E8CA02E', warn: '#C4A77D', warnSoft: '#C4A77D2E',
      danger: '#B5776B', dangerSoft: '#B5776B2E', onAccent: '#FFFFFF',
    },
  },
  {
    id: 'maillard',
    name: '美拉德',
    mode: 'light',
    description: '奶油底 + 焦糖 / 黄油，轻盈烘焙感、暖而不沉',
    colors: {
      bg: '#FAF4EC', surface: '#FFF8EE', surfaceElevated: '#FFFFFF', input: '#F3E7D6',
      border: '#EAD9C2', borderSoft: '#EAD9C2AA', text: '#4E3B2C', textMuted: '#96816B', textFaint: '#B8A38B',
      accent: '#CC8A55', accentSoft: '#CC8A552E', ok: '#77C4A8', okSoft: '#77C4A82E',
      info: '#B49BD8', infoSoft: '#B49BD82E', warn: '#EFC06E', warnSoft: '#EFC06E2E',
      danger: '#E2736C', dangerSoft: '#E2736C2E', onAccent: '#4E3B2C',
    },
  },
  {
    id: 'forest',
    name: '森林苔绿',
    mode: 'light',
    description: '晨雾白底 + 苔绿 / 抹茶，清新自然、通透呼吸感',
    colors: {
      bg: '#F2F6EF', surface: '#FBFDF8', surfaceElevated: '#FFFFFF', input: '#E7EFE2',
      border: '#D8E3D2', borderSoft: '#D8E3D2AA', text: '#3D4A3E', textMuted: '#7F8F7D', textFaint: '#A2B09E',
      accent: '#7FA883', accentSoft: '#7FA8832E', ok: '#58B8A0', okSoft: '#58B8A02E',
      info: '#A99BD6', infoSoft: '#A99BD62E', warn: '#E8BC62', warnSoft: '#E8BC622E',
      danger: '#E07267', dangerSoft: '#E072672E', onAccent: '#FFFFFF',
    },
  },
  {
    id: 'ocean',
    name: '海盐晨蓝',
    mode: 'light',
    description: '浅海玻璃底 + 雾蓝 / 海盐青，清透理性、轻盈明亮',
    colors: {
      bg: '#EFF4F9', surface: '#F9FBFE', surfaceElevated: '#FFFFFF', input: '#E3ECF5',
      border: '#D2DFEC', borderSoft: '#D2DFECAA', text: '#37455A', textMuted: '#7C8CA3', textFaint: '#A3B1C4',
      accent: '#6292D6', accentSoft: '#6292D62E', ok: '#5FC2A4', okSoft: '#5FC2A42E',
      info: '#B7A3E0', infoSoft: '#B7A3E02E', warn: '#EFC275', warnSoft: '#EFC2752E',
      danger: '#E27A70', dangerSoft: '#E27A702E', onAccent: '#FFFFFF',
    },
  },
  {
    id: 'terracotta',
    name: '奶油陶土',
    mode: 'light',
    description: '奶油底 + 陶土红 / 焦糖，手作温暖质感',
    colors: {
      bg: '#FAF3EA', surface: '#FFF9F1', surfaceElevated: '#FFF9F1', input: '#F4E7D7',
      border: '#EBDAC8', borderSoft: '#EBDAC8AA', text: '#4B3A2E', textMuted: '#93806F', textFaint: '#B5A48F',
      accent: '#C96F4A', accentSoft: '#C96F4A2E', ok: '#8FAE8B', okSoft: '#8FAE8B2E',
      info: '#DEA276', infoSoft: '#DEA2762E', warn: '#D9A441', warnSoft: '#D9A4412E',
      danger: '#B5544A', dangerSoft: '#B5544A2E', onAccent: '#FFFFFF',
    },
  },
  {
    id: 'lavender',
    name: '薰衣草黄昏',
    mode: 'light',
    description: '雾紫底 + 柔雾薰衣草 / 蜜桃橙，柔和梦幻',
    colors: {
      bg: '#F5F1FA', surface: '#FFFFFF', surfaceElevated: '#FFFFFF', input: '#EFEAF9',
      border: '#E3DDF3', borderSoft: '#E3DDF3AA', text: '#3F3A55', textMuted: '#8A82A4', textFaint: '#ADA5C2',
      accent: '#9D8DDD', accentSoft: '#9D8DDD2E', ok: '#6FC2A0', okSoft: '#6FC2A02E',
      info: '#82B4DC', infoSoft: '#82B4DC2E', warn: '#EFAF60', warnSoft: '#EFAF602E',
      danger: '#E2708A', dangerSoft: '#E2708A2E', onAccent: '#FFFFFF',
    },
  },
  {
    id: 'graphite',
    name: '浅石青柠',
    mode: 'light',
    description: '浅石纸底 + 青柠 / 薄荷，清爽现代、干净利落',
    colors: {
      bg: '#F2F3EF', surface: '#FAFBF7', surfaceElevated: '#FFFFFF', input: '#E8ECE3',
      border: '#D9DFD0', borderSoft: '#D9DFD0AA', text: '#3D423A', textMuted: '#828A7B', textFaint: '#A5AD9C',
      accent: '#8DB95C', accentSoft: '#8DB95C2E', ok: '#4FBFA0', okSoft: '#4FBFA02E',
      info: '#7FAAD4', infoSoft: '#7FAAD42E', warn: '#E5BC5C', warnSoft: '#E5BC5C2E',
      danger: '#DD6E5F', dangerSoft: '#DD6E5F2E', onAccent: '#FFFFFF',
    },
  },
];

export function findTheme(id: string | undefined): ThemeDefinition {
  return THEMES.find((theme) => theme.id === id) ?? THEMES.find((theme) => theme.id === DEFAULT_THEME_ID) ?? THEMES[0]!;
}
