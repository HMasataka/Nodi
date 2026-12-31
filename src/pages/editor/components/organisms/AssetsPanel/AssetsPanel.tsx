import { ColorsSection, type ColorsSectionProps } from "@/pages/editor/components/organisms/AssetsPanel/ColorsSection.tsx";
import { ComponentsSection, type ComponentsSectionProps } from "@/pages/editor/components/organisms/AssetsPanel/ComponentsSection.tsx";
import { fontFilesOf, FontFilesSection, type FontFilesSectionProps } from "@/pages/editor/components/organisms/AssetsPanel/FontFilesSection.tsx";
import { SpacingSection, type SpacingSectionProps } from "@/pages/editor/components/organisms/AssetsPanel/SpacingSection.tsx";
import { TextStylesSection, type TextStylesSectionProps } from "@/pages/editor/components/organisms/AssetsPanel/TextStylesSection.tsx";
import { ThemesSection, type ThemesSectionProps } from "@/pages/editor/components/organisms/AssetsPanel/ThemesSection.tsx";
import { VariablesSection, type VariablesSectionProps } from "@/pages/editor/components/organisms/AssetsPanel/VariablesSection.tsx";

/** 節ごとに、並べる項目とその操作を渡す。 */
export interface AssetsPanelProps {
  components: ComponentsSectionProps;
  themes: ThemesSectionProps;
  colors: ColorsSectionProps;
  spacing: SpacingSectionProps;
  variables: VariablesSectionProps;
  textStyles: TextStylesSectionProps;
  /** 渡さなければ、フォントファイルの節を出さず、ドロップも受け付けない。 */
  fonts?: FontFilesSectionProps;
}

// 左パネルのアセット。文書全体で共有する定義を、コンポーネント、テーマ、色、余白、変数、文字スタイル、フォントファイルの順に並べる。
export function AssetsPanel({ components, themes, colors, spacing, variables, textStyles, fonts }: AssetsPanelProps) {
  // ttf・otf のファイルをパネルへドロップすると、フォントファイルとして取り込む。
  return <aside className="sidebar assets" aria-label="アセット"
    onDragOver={(event) => { if (fonts && event.dataTransfer.types.includes("Files")) event.preventDefault(); }}
    onDrop={(event) => {
      const files = fontFilesOf(event.dataTransfer.files);
      if (!fonts || files.length === 0) return;
      event.preventDefault();
      fonts.onImport(files);
    }}>
    <ComponentsSection {...components} />
    <ThemesSection {...themes} />
    <ColorsSection {...colors} />
    <SpacingSection {...spacing} />
    <VariablesSection {...variables} type="number" />
    <VariablesSection {...variables} type="font" />
    <TextStylesSection {...textStyles} />
    {fonts && <FontFilesSection {...fonts} />}
  </aside>;
}
