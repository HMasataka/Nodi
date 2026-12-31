import { Result } from "@praha/byethrow";
import type { z } from "zod";

import type { AgentApi } from "@/agent/api.ts";
import { describeIssues } from "@/document/issues.ts";
import { agentInputs, type SyncMethod } from "@/agent/contracts.ts";
import { DEFAULT_NOTE_HEIGHT, DEFAULT_NOTE_WIDTH, DEFAULT_SHADOW_KIND, DEFAULT_SHADOW_SPREAD } from "@/document/types.ts";

/** MCP の要求の引数を確かめる。不正なら、どの項目がなぜ不正かを文にして返す。 */
export function parseInput<Input>(schema: z.ZodType<Input>, args: unknown): Result.Result<Input, Error> {
  const parsed = Result.parse(schema, args);
  return Result.isSuccess(parsed) ? parsed : Result.fail(new Error(describeIssues(parsed.error)));
}

export type AgentResponse = { ok: true; data: unknown } | { ok: false; error: string };

type Inputs = { [Method in SyncMethod]: z.output<(typeof agentInputs)[Method]> };

/** 操作ごとの処理。操作を contracts.ts に足して、ここに書き忘れると型エラーになる。非同期の操作は useMcpBridge.ts で振り分ける。 */
const handlers: { [Method in SyncMethod]: (api: AgentApi, input: Inputs[Method]) => Result.Result<unknown, Error> } = {
  get_state: (api) => api.getState(),
  get_element: (api, { id }) => api.getElement(id),
  select_element: (api, { id }) => api.select(id),
  list_revisions: (api) => api.listRevisions(),
  get_revision_element: (api, { revisionId, elementId }) => api.getRevisionElement(revisionId, elementId),
  compare_revisions: (api, { fromRevisionId, toRevisionId, elementId }) => api.compareRevisions(fromRevisionId, toRevisionId, elementId),
  check_layout: (api, { frameId, ignoreIds }) => api.checkLayout(frameId, ignoreIds),
  measure_elements: (api, { revisionId, firstId, secondId }) => api.measureElements(revisionId, firstId, secondId),
  add_element: (api, input) => api.add(input.type === "note"
      ? { ...input, width: input.width ?? DEFAULT_NOTE_WIDTH, height: input.height ?? DEFAULT_NOTE_HEIGHT }
      : input),
  rename_element: (api, { id, name }) => api.rename(id, name),
  reparent_element: (api, { id, ...options }) => api.reparent(id, options),
  reorder_element: (api, { id, direction }) => api.reorder(id, direction),
  move_element: (api, { id, x, y }) => api.move(id, x, y),
  set_text_content: (api, { id, content }) => api.setTextContent(id, content),
  set_element_geometry: (api, { id, ...geometry }) => api.setGeometry(id, geometry),
  set_rotation: (api, { id, rotation }) => api.setRotation(id, rotation),
  set_skew: (api, { id, ...patch }) => api.setSkew(id, patch),
  set_flip: (api, { id, ...patch }) => api.setFlip(id, patch),
  set_opacity: (api, { id, opacity }) => api.setOpacity(id, opacity),
  set_shadows: (api, { id, shadows }) => api.setShadows(id, shadows.map((shadow) => ({ kind: shadow.kind ?? DEFAULT_SHADOW_KIND, spread: shadow.spread ?? DEFAULT_SHADOW_SPREAD, ...shadow }))),
  set_blend_mode: (api, { id, mode }) => api.setBlendMode(id, mode),
  set_grain: (api, { id, grain }) => api.setGrain(id, grain),
  set_blur: (api, { id, blur }) => api.setBlur(id, blur),
  set_backdrop_blur: (api, { id, blur }) => api.setBackdropBlur(id, blur),
  set_mask: (api, { id, isMask }) => api.setMask(id, isMask),
  set_pinned_edge: (api, { id, edge }) => api.setPinnedEdge(id, edge),
  set_layout_positioning: (api, { id, positioning }) => api.setLayoutPositioning(id, positioning),
  set_visible: (api, { id, visible }) => api.setVisible(id, visible),
  set_interactions: (api, { id, ...patch }) => api.setInteractions(id, patch),
  set_annotation: (api, { id, annotation }) => api.setAnnotation(id, annotation),
  set_shape_style: (api, { id, ...style }) => api.setShapeStyle(id, style),
  set_path: (api, { id, ...path }) => api.setPath(id, path),
  set_frame_style: (api, { id, ...style }) => api.setFrameStyle(id, style),
  set_size_constraint: (api, { id, axis, ...patch }) => api.setSizeConstraint(id, axis, patch),
  set_frame_layout: (api, { id, ...patch }) => api.setFrameLayout(id, patch),
  add_spacing_token: (api, { name, value }) => api.addSpacingToken(name, value),
  rename_spacing_token: (api, { id, name }) => api.renameSpacingToken(id, name),
  set_spacing_token: (api, { id, value }) => api.setSpacingToken(id, value),
  remove_spacing_token: (api, { id }) => api.removeSpacingToken(id),
  list_palette: (api) => api.listPalette(),
  add_palette_color: (api, { name, color }) => api.addPaletteColor({ name, color }),
  rename_palette_color: (api, { id, name }) => api.renamePaletteColor(id, name),
  set_palette_color: (api, { id, color }) => api.setPaletteColor(id, color),
  remove_palette_color: (api, { id }) => api.removePaletteColor(id),
  duplicate_palette_color: (api, { id }) => api.duplicatePaletteColor(id),
  list_fonts: (api) => api.listFonts(),
  add_font: (api, { source }) => api.addFont(source),
  remove_font: (api, { id }) => api.removeFont(id),
  list_variables: (api) => api.listVariables(),
  add_variable: (api, input) => api.addVariable(input),
  update_variable: (api, { id, ...patch }) => api.updateVariable(id, patch),
  remove_variable: (api, { id }) => api.removeVariable(id),
  bind_variable: (api, { id, target, variableId }) => api.bindVariable(id, target, variableId),
  list_text_styles: (api) => api.listTextStyles(),
  add_text_style: (api, input) => api.addTextStyle(input),
  update_text_style: (api, { id, ...patch }) => api.updateTextStyle(id, patch),
  remove_text_style: (api, { id }) => api.removeTextStyle(id),
  apply_text_style: (api, { id, textStyleId }) => api.applyTextStyle(id, textStyleId),
  list_pages: (api) => api.listPages(),
  add_page: (api, { name }) => api.addPage(name),
  rename_page: (api, { id, name }) => api.renamePage(id, name),
  move_page: (api, { id, index }) => api.movePage(id, index),
  remove_page: (api, { id }) => api.removePage(id),
  list_themes: (api) => api.listThemes(),
  set_themes: (api, { themes }) => api.setThemes(themes),
  rename_theme: (api, { from, to }) => api.renameTheme(from, to),
  set_palette_theme_color: (api, { id, theme, color }) => api.setPaletteThemeColor(id, theme, color),
  set_frame_theme: (api, { id, theme }) => api.setFrameTheme(id, theme),
  search_icons: (api, { query, library, limit }) => api.searchIcons(query, library, limit),
  set_note: (api, { id, ...patch }) => api.setNote(id, patch),
  set_icon: (api, { id, ...patch }) => api.setIcon(id, patch),
  set_border: (api, { id, border }) => api.setBorder(id, border),
  set_image_style: (api, { id, ...style }) => api.setImageStyle(id, style),
  set_image_filters: (api, { id, filters }) => api.setImageFilters(id, filters),
  set_text_style: (api, { id, ...style }) => api.setTextStyle(id, style),
  set_text_marks: (api, { id, marks }) => api.setTextMarks(id, marks),
  batch: (api, { operations }) => api.batch(operations, dispatchAgentRequest),
  combine_shapes: (api, { ids, operation }) => api.combineShapes(ids, operation),
  delete_element: (api, { id }) => api.delete(id),
  duplicate_element: (api, { id }) => api.duplicate(id),
  list_components: (api) => api.listComponents(),
  create_component: (api, { sourceId, name }) => api.createComponent(sourceId, name),
  rename_component: (api, { id, name }) => api.renameComponent(id, name),
  remove_component: (api, { id }) => api.removeComponent(id),
  duplicate_component: (api, { id }) => api.duplicateComponent(id),
  add_instance: (api, input) => api.addInstance(input),
  set_instance_override: (api, { id, childId, override }) => api.setInstanceOverride(id, childId, override),
  reset_instance_override: (api, { id, childId, paths }) => api.resetInstanceOverride(id, childId, paths),
  detach_instance: (api, { id }) => api.detachInstance(id),
  set_repeat: (api, { id, repeat }) => api.setRepeat(id, repeat),
  expand_repeat: (api, { id }) => api.expandRepeat(id),
  add_component_property: (api, { componentId, name, values }) => api.addComponentProperty(componentId, name, values),
  update_component_property: (api, { componentId, name, newName, values, renames }) =>
      api.updateComponentProperty(componentId, name, { ...(newName === undefined ? {} : { name: newName }), ...(values === undefined ? {} : { values }), ...(renames === undefined ? {} : { renames }) }),
  remove_component_property: (api, { componentId, name }) => api.removeComponentProperty(componentId, name),
  add_component_variant: (api, { componentId, values }) => api.addComponentVariant(componentId, values),
  remove_component_variant: (api, { componentId, values }) => api.removeComponentVariant(componentId, values),
  set_component_variant_override: (api, { componentId, values, childId, override }) => api.setComponentVariantOverride(componentId, values, childId, override),
  reset_component_variant_override: (api, { componentId, values, childId, paths }) => api.resetComponentVariantOverride(componentId, values, childId, paths),
  set_instance_variant: (api, { id, values }) => api.setInstanceVariant(id, values),
  set_component_slot: (api, { componentId, nodeId, slot }) => api.setComponentSlot(componentId, nodeId, slot),
  fill_slot: (api, { id, slotId, nodeIds }) => api.fillSlot(id, slotId, nodeIds),
  reset_slot: (api, { id, slotId }) => api.resetSlot(id, slotId),
};
const schemas: { [Method in SyncMethod]: z.ZodType<Inputs[Method]> } = agentInputs;

function handle<Method extends SyncMethod>(api: AgentApi, method: Method, args: unknown): Result.Result<unknown, Error> {
  const input = parseInput(schemas[method], args);
  return Result.isSuccess(input) ? handlers[method](api, input.value) : input;
}

const isSyncMethod = (method: string): method is SyncMethod => Object.prototype.hasOwnProperty.call(handlers, method);

export function dispatchAgentRequest(api: AgentApi, method: string, args: unknown): AgentResponse {
  const result = isSyncMethod(method) ? handle(api, method, args) : Result.fail(new Error(`未知の操作です: ${method}`));
  return Result.isFailure(result)
    ? { ok: false, error: result.error.message }
    : { ok: true, data: result.value };
}
