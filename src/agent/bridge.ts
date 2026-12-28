import { Result } from "@praha/byethrow";
import type { z } from "zod";

import type { AgentApi } from "@/agent/api.ts";
import { agentInputs } from "@/agent/contracts.ts";
import { describeIssues } from "@/document/issues.ts";
import { DEFAULT_NOTE_HEIGHT, DEFAULT_NOTE_WIDTH, DEFAULT_SHADOW_KIND, DEFAULT_SHADOW_SPREAD } from "@/document/types.ts";

/** MCP の要求の引数を確かめる。不正なら、どの項目がなぜ不正かを文にして返す。 */
export function parseInput<Input>(schema: z.ZodType<Input>, args: unknown): Result.Result<Input, Error> {
  const parsed = Result.parse(schema, args);
  return Result.isSuccess(parsed) ? parsed : Result.fail(new Error(describeIssues(parsed.error)));
}

function withInput<Input, Output>(
  schema: z.ZodType<Input>,
  args: unknown,
  action: (input: Input) => Result.Result<Output, Error>,
): Result.Result<Output, Error> {
  const input = parseInput(schema, args);
  return Result.isSuccess(input) ? action(input.value) : input;
}

export type AgentResponse = { ok: true; data: unknown } | { ok: false; error: string };

export function dispatchAgentRequest(api: AgentApi, method: string, args: unknown): AgentResponse {
  const result = (() => {
    switch (method) {
      case "get_state": return withInput(agentInputs.get_state, args, () => api.getState());
      case "get_element": return withInput(agentInputs.get_element, args, ({ id }) => api.getElement(id));
      case "select_element": return withInput(agentInputs.select_element, args, ({ id }) => api.select(id));
      case "list_revisions": return withInput(agentInputs.list_revisions, args, () => api.listRevisions());
      case "get_revision_element": return withInput(agentInputs.get_revision_element, args, ({ revisionId, elementId }) => api.getRevisionElement(revisionId, elementId));
      case "compare_revisions": return withInput(agentInputs.compare_revisions, args, ({ fromRevisionId, toRevisionId, elementId }) => api.compareRevisions(fromRevisionId, toRevisionId, elementId));
      case "measure_elements": return withInput(agentInputs.measure_elements, args, ({ revisionId, firstId, secondId }) => api.measureElements(revisionId, firstId, secondId));
      case "add_element": return withInput(agentInputs.add_element, args, (input) => api.add(input.type === "note"
        ? { ...input, width: input.width ?? DEFAULT_NOTE_WIDTH, height: input.height ?? DEFAULT_NOTE_HEIGHT }
        : input));
      case "rename_element": return withInput(agentInputs.rename_element, args, ({ id, name }) => api.rename(id, name));
      case "reparent_element": return withInput(agentInputs.reparent_element, args, ({ id, ...options }) => api.reparent(id, options));
      case "reorder_element": return withInput(agentInputs.reorder_element, args, ({ id, direction }) => api.reorder(id, direction));
      case "move_element": return withInput(agentInputs.move_element, args, ({ id, x, y }) => api.move(id, x, y));
      case "set_text_content": return withInput(agentInputs.set_text_content, args, ({ id, content }) => api.setTextContent(id, content));
      case "set_element_geometry": return withInput(agentInputs.set_element_geometry, args, ({ id, ...geometry }) => api.setGeometry(id, geometry));
      case "set_rotation": return withInput(agentInputs.set_rotation, args, ({ id, rotation }) => api.setRotation(id, rotation));
      case "set_flip": return withInput(agentInputs.set_flip, args, ({ id, ...patch }) => api.setFlip(id, patch));
      case "set_opacity": return withInput(agentInputs.set_opacity, args, ({ id, opacity }) => api.setOpacity(id, opacity));
      case "set_shadows": return withInput(agentInputs.set_shadows, args, ({ id, shadows }) => api.setShadows(id, shadows.map((shadow) => ({ kind: shadow.kind ?? DEFAULT_SHADOW_KIND, spread: shadow.spread ?? DEFAULT_SHADOW_SPREAD, ...shadow }))));
      case "set_blur": return withInput(agentInputs.set_blur, args, ({ id, blur }) => api.setBlur(id, blur));
      case "set_mask": return withInput(agentInputs.set_mask, args, ({ id, isMask }) => api.setMask(id, isMask));
      case "set_layout_positioning": return withInput(agentInputs.set_layout_positioning, args, ({ id, positioning }) => api.setLayoutPositioning(id, positioning));
      case "set_visible": return withInput(agentInputs.set_visible, args, ({ id, visible }) => api.setVisible(id, visible));
      case "set_annotation": return withInput(agentInputs.set_annotation, args, ({ id, annotation }) => api.setAnnotation(id, annotation));
      case "set_shape_style": return withInput(agentInputs.set_shape_style, args, ({ id, ...style }) => api.setShapeStyle(id, style));
      case "set_path": return withInput(agentInputs.set_path, args, ({ id, ...path }) => api.setPath(id, path));
      case "set_frame_style": return withInput(agentInputs.set_frame_style, args, ({ id, ...style }) => api.setFrameStyle(id, style));
      case "set_size_constraint": return withInput(agentInputs.set_size_constraint, args, ({ id, axis, ...patch }) => api.setSizeConstraint(id, axis, patch));
      case "set_frame_layout": return withInput(agentInputs.set_frame_layout, args, ({ id, ...patch }) => api.setFrameLayout(id, patch));
      case "add_spacing_token": return withInput(agentInputs.add_spacing_token, args, ({ name, value }) => api.addSpacingToken(name, value));
      case "rename_spacing_token": return withInput(agentInputs.rename_spacing_token, args, ({ id, name }) => api.changeSpacingToken(id, { name }));
      case "set_spacing_token": return withInput(agentInputs.set_spacing_token, args, ({ id, value }) => api.changeSpacingToken(id, { value }));
      case "remove_spacing_token": return withInput(agentInputs.remove_spacing_token, args, ({ id }) => api.changeSpacingToken(id, { remove: true }));
      case "list_palette": return withInput(agentInputs.list_palette, args, () => api.listPalette());
      case "add_palette_color": return withInput(agentInputs.add_palette_color, args, ({ name, color }) => api.addPaletteColor({ name, color }));
      case "rename_palette_color": return withInput(agentInputs.rename_palette_color, args, ({ id, name }) => api.changePaletteColor(id, { name }));
      case "set_palette_color": return withInput(agentInputs.set_palette_color, args, ({ id, color }) => api.changePaletteColor(id, { color }));
      case "remove_palette_color": return withInput(agentInputs.remove_palette_color, args, ({ id }) => api.changePaletteColor(id, { remove: true }));
      case "duplicate_palette_color": return withInput(agentInputs.duplicate_palette_color, args, ({ id }) => api.changePaletteColor(id, { duplicate: true }));
      case "list_fonts": return withInput(agentInputs.list_fonts, args, () => api.listFonts());
      case "add_font": return withInput(agentInputs.add_font, args, ({ source }) => api.addFont(source));
      case "remove_font": return withInput(agentInputs.remove_font, args, ({ id }) => api.removeFont(id));
      case "list_variables": return withInput(agentInputs.list_variables, args, () => api.listVariables());
      case "add_variable": return withInput(agentInputs.add_variable, args, (input) => api.addVariable(input));
      case "update_variable": return withInput(agentInputs.update_variable, args, ({ id, ...patch }) => api.updateVariable(id, patch));
      case "remove_variable": return withInput(agentInputs.remove_variable, args, ({ id }) => api.removeVariable(id));
      case "bind_variable": return withInput(agentInputs.bind_variable, args, ({ id, target, variableId }) => api.bindVariable(id, target, variableId));
      case "list_themes": return withInput(agentInputs.list_themes, args, () => api.listThemes());
      case "set_themes": return withInput(agentInputs.set_themes, args, ({ themes }) => api.setThemes(themes));
      case "rename_theme": return withInput(agentInputs.rename_theme, args, ({ from, to }) => api.renameTheme(from, to));
      case "set_palette_theme_color": return withInput(agentInputs.set_palette_theme_color, args, ({ id, theme, color }) => api.setPaletteThemeColor(id, theme, color));
      case "set_frame_theme": return withInput(agentInputs.set_frame_theme, args, ({ id, theme }) => api.setFrameTheme(id, theme));
      case "search_icons": return withInput(agentInputs.search_icons, args, ({ query, library, limit }) => api.searchIcons(query, library, limit));
      case "set_note": return withInput(agentInputs.set_note, args, ({ id, ...patch }) => api.setNote(id, patch));
      case "set_icon": return withInput(agentInputs.set_icon, args, ({ id, ...patch }) => api.setIcon(id, patch));
      case "set_border": return withInput(agentInputs.set_border, args, ({ id, border }) => api.setBorder(id, border));
      case "set_image_style": return withInput(agentInputs.set_image_style, args, ({ id, ...style }) => api.setImageStyle(id, style));
      case "set_image_filters": return withInput(agentInputs.set_image_filters, args, ({ id, filters }) => api.setImageFilters(id, filters));
      case "set_text_style": return withInput(agentInputs.set_text_style, args, ({ id, ...style }) => api.setTextStyle(id, style));
      case "set_text_marks": return withInput(agentInputs.set_text_marks, args, ({ id, marks }) => api.setTextMarks(id, marks));
      case "batch": return withInput(agentInputs.batch, args, ({ operations }) => api.batch(operations, dispatchAgentRequest));
      case "delete_element": return withInput(agentInputs.delete_element, args, ({ id }) => api.delete(id));
      case "duplicate_element": return withInput(agentInputs.duplicate_element, args, ({ id }) => api.duplicate(id));
      case "list_components": return withInput(agentInputs.list_components, args, () => api.listComponents());
      case "create_component": return withInput(agentInputs.create_component, args, ({ sourceId, name }) => api.createComponent(sourceId, name));
      case "rename_component": return withInput(agentInputs.rename_component, args, ({ id, name }) => api.renameComponent(id, name));
      case "remove_component": return withInput(agentInputs.remove_component, args, ({ id }) => api.removeComponent(id));
      case "duplicate_component": return withInput(agentInputs.duplicate_component, args, ({ id }) => api.duplicateComponent(id));
      case "add_instance": return withInput(agentInputs.add_instance, args, (input) => api.addInstance(input));
      case "set_instance_override": return withInput(agentInputs.set_instance_override, args, ({ id, childId, override }) => api.setInstanceOverride(id, childId, override));
      case "reset_instance_override": return withInput(agentInputs.reset_instance_override, args, ({ id, childId, paths }) => api.resetInstanceOverride(id, childId, paths));
      case "detach_instance": return withInput(agentInputs.detach_instance, args, ({ id }) => api.detachInstance(id));
      case "add_component_property": return withInput(agentInputs.add_component_property, args, ({ componentId, name, values }) => api.addComponentProperty(componentId, name, values));
      case "update_component_property": return withInput(agentInputs.update_component_property, args, ({ componentId, name, newName, values, renames }) =>
        api.updateComponentProperty(componentId, name, { ...(newName === undefined ? {} : { name: newName }), ...(values === undefined ? {} : { values }), ...(renames === undefined ? {} : { renames }) }));
      case "remove_component_property": return withInput(agentInputs.remove_component_property, args, ({ componentId, name }) => api.removeComponentProperty(componentId, name));
      case "add_component_variant": return withInput(agentInputs.add_component_variant, args, ({ componentId, values }) => api.addComponentVariant(componentId, values));
      case "remove_component_variant": return withInput(agentInputs.remove_component_variant, args, ({ componentId, values }) => api.removeComponentVariant(componentId, values));
      case "set_component_variant_override": return withInput(agentInputs.set_component_variant_override, args, ({ componentId, values, childId, override }) => api.setComponentVariantOverride(componentId, values, childId, override));
      case "reset_component_variant_override": return withInput(agentInputs.reset_component_variant_override, args, ({ componentId, values, childId, paths }) => api.resetComponentVariantOverride(componentId, values, childId, paths));
      case "set_instance_variant": return withInput(agentInputs.set_instance_variant, args, ({ id, values }) => api.setInstanceVariant(id, values));
      case "set_component_slot": return withInput(agentInputs.set_component_slot, args, ({ componentId, nodeId, slot }) => api.setComponentSlot(componentId, nodeId, slot));
      case "fill_slot": return withInput(agentInputs.fill_slot, args, ({ id, slotId, nodeIds }) => api.fillSlot(id, slotId, nodeIds));
      case "reset_slot": return withInput(agentInputs.reset_slot, args, ({ id, slotId }) => api.resetSlot(id, slotId));
      default: return Result.fail(new Error(`未知の操作です: ${method}`));
    }
  })();
  return Result.isFailure(result)
    ? { ok: false, error: result.error.message }
    : { ok: true, data: result.value };
}
