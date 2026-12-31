// 由 pnpm run sync:tokens 生成，请在 scripts/design-system 中维护。
export const themes = [
  "base",
  "walsin"
] as const;
export const defaultTheme = "walsin" as const;
export const primary = {
  "base": "#3157d5",
  "walsin": "#002a8f"
} as const;
export const css = `:root[data-wl-theme-host], :root[data-wl-theme-host] body, [data-wl-theme-scope] {
  --wl-font-family-sans: "Microsoft YaHei UI", "Microsoft YaHei", "PingFang SC", "Hiragino Sans GB", Arial, sans-serif;
  --wl-color-info: #909399;
  --wl-color-info-light-1: #9b9ea3;
  --wl-color-info-light-2: #a7a9ae;
  --wl-color-info-light-3: #b2b4b8;
  --wl-color-info-light-4: #bdbfc3;
  --wl-color-info-light-5: #c9cacd;
  --wl-color-info-light-6: #d4d5d7;
  --wl-color-info-light-7: #dfe0e2;
  --wl-color-info-light-8: #ebebec;
  --wl-color-info-light-9: #f6f6f7;
  --wl-color-info-dark-1: #909399;
  --wl-color-info-dark-2: #909399;
  --wl-color-info-dark-3: #909399;
  --wl-color-info-dark-4: #909399;
  --wl-text-placeholder: rgba(0, 0, 0, 0.25);
  --wl-text-disabled: rgba(0, 0, 0, 0.25);
  --wl-border-color-light: #f0f0f0;
  --wl-border-color-lighter: #f5f5f5;
  --wl-border-color-extra-light: rgba(0, 0, 0, 0.04);
  --wl-border-color-dark: rgba(0, 0, 0, 0.06);
  --wl-border-color-darker: rgba(0, 0, 0, 0.15);
  --wl-fill-color: #f0f0f0;
  --wl-fill-color-lighter: rgba(0, 0, 0, 0.04);
  --wl-fill-color-dark: rgba(0, 0, 0, 0.45);
  --wl-fill-color-darker: rgba(0, 0, 0, 0.75);
  --wl-fill-color-blank: #ffffff;
  --wl-mask-color: rgba(0, 0, 0, 0.45);
  --wl-mask-color-extra-light: rgba(0, 0, 0, 0.30);
  --wl-font-size-extra-large: 32px;
  --wl-font-size-large: 24px;
  --wl-font-size-medium: 16px;
  --wl-font-size-body: 14px;
  --wl-font-size-small: 12px;
  --wl-font-size-extra-small: 10px;
  --wl-font-weight-primary: 500;
  --wl-font-weight-light: 300;
  --wl-font-weight-regular: 400;
  --wl-font-weight-medium: 500;
  --wl-font-weight-semi: 600;
  --wl-shadow: 0px 3px 8px 0px rgba(0, 0, 0, 0.05);
  --wl-shadow-light: 0px 4px 10px 0px rgba(0, 0, 0, 0.1);
  --wl-shadow-lighter: 0px 6px 12px 0px rgba(0, 0, 0, 0.12);
  --wl-shadow-dark: 0px 16px 48px 16px rgba(0, 0, 0, 0.08), 0px 12px 32px rgba(0, 0, 0, 0.12), 0px 8px 16px -8px rgba(0, 0, 0, 0.16);
  --wl-border-radius-small: 2px;
  --wl-border-radius-round: 20px;
  --wl-border-radius-circle: 100%;
  --wl-line-height-1: 20px;
  --wl-line-height-2: 20px;
  --wl-line-height-3: 20px;
  --wl-line-height-4: 20px;
  --wl-line-height-5: 20px;
  --wl-line-height-6: 20px;
  --wl-line-height-7: 20px;
  --wl-line-height-8: 20px;
  --wl-line-height-9: 20px;
  --wl-component-size-small: 28px;
  --wl-component-size-large: 40px;
  --wl-component-size-default: 32px;
  --wl-padding: 12px;
  --wl-padding-large: 24px;
  --wl-padding-small: 12px;
  --wl-sidebar-bg-active: rgba(255, 255, 255, 0.11);
  --wl-sidebar-width: 240px;
  --wl-menu-item-font-size: 16px;
  --wl-menu-item-height: 40px;
  --wl-surface-panel: #ffffff;
  --wl-toolbar-gap: 8px;
  --wl-table-header-height: 44px;
  --el-bg-color: var(--wl-surface-panel);
  --el-bg-color-page: var(--wl-surface-page);
  --el-font-family: var(--wl-font-family-sans);
  --el-component-size: var(--wl-component-size-default);
  --ds-primary: var(--wl-color-primary);
  --ds-primary-hover: var(--wl-color-primary-light-1);
  --ds-primary-active: var(--wl-color-primary-dark-1);
  --ds-primary-light: var(--wl-color-primary-light-9);
  --ag-row-height: var(--wl-table-row-height);
  --ag-header-height: var(--wl-table-header-height);
  --wk-font-family-sans: var(--wl-font-family-sans);
  --el-color-danger: var(--wl-color-danger);
  --el-color-error: var(--wl-color-error);
  --el-color-danger-light-1: var(--wl-color-danger-light-1);
  --el-color-error-light-1: var(--wl-color-error-light-1);
  --el-color-danger-light-2: var(--wl-color-danger-light-2);
  --el-color-error-light-2: var(--wl-color-error-light-2);
  --el-color-danger-light-3: var(--wl-color-danger-light-3);
  --el-color-error-light-3: var(--wl-color-error-light-3);
  --el-color-danger-light-4: var(--wl-color-danger-light-4);
  --el-color-error-light-4: var(--wl-color-error-light-4);
  --el-color-danger-light-5: var(--wl-color-danger-light-5);
  --el-color-error-light-5: var(--wl-color-error-light-5);
  --el-color-danger-light-6: var(--wl-color-danger-light-6);
  --el-color-error-light-6: var(--wl-color-error-light-6);
  --el-color-danger-light-7: var(--wl-color-danger-light-7);
  --el-color-error-light-7: var(--wl-color-error-light-7);
  --el-color-danger-light-8: var(--wl-color-danger-light-8);
  --el-color-error-light-8: var(--wl-color-error-light-8);
  --el-color-danger-light-9: var(--wl-color-danger-light-9);
  --el-color-error-light-9: var(--wl-color-error-light-9);
  --el-color-danger-dark-1: var(--wl-color-danger-dark-1);
  --el-color-error-dark-1: var(--wl-color-error-dark-1);
  --el-color-danger-dark-2: var(--wl-color-danger-dark-2);
  --el-color-error-dark-2: var(--wl-color-error-dark-2);
  --el-color-danger-dark-3: var(--wl-color-danger-dark-3);
  --el-color-error-dark-3: var(--wl-color-error-dark-3);
  --el-color-danger-dark-4: var(--wl-color-danger-dark-4);
  --el-color-error-dark-4: var(--wl-color-error-dark-4);
  --el-color-info: var(--wl-color-info);
  --el-color-info-light-1: var(--wl-color-info-light-1);
  --el-color-info-light-2: var(--wl-color-info-light-2);
  --el-color-info-light-3: var(--wl-color-info-light-3);
  --el-color-info-light-4: var(--wl-color-info-light-4);
  --el-color-info-light-5: var(--wl-color-info-light-5);
  --el-color-info-light-6: var(--wl-color-info-light-6);
  --el-color-info-light-7: var(--wl-color-info-light-7);
  --el-color-info-light-8: var(--wl-color-info-light-8);
  --el-color-info-light-9: var(--wl-color-info-light-9);
  --el-color-info-dark-1: var(--wl-color-info-dark-1);
  --el-color-info-dark-2: var(--wl-color-info-dark-2);
  --el-color-info-dark-3: var(--wl-color-info-dark-3);
  --el-color-info-dark-4: var(--wl-color-info-dark-4);
  --el-text-color-primary: var(--wl-text-primary);
  --el-text-color-regular: var(--wl-text-regular);
  --el-text-color-secondary: var(--wl-text-secondary);
  --el-text-color-placeholder: var(--wl-text-placeholder);
  --el-text-color-disabled: var(--wl-text-disabled);
  --el-border-color: var(--wl-border-color);
  --el-border-color-light: var(--wl-border-color-light);
  --el-border-color-lighter: var(--wl-border-color-lighter);
  --el-border-color-extra-light: var(--wl-border-color-extra-light);
  --el-border-color-dark: var(--wl-border-color-dark);
  --el-border-color-darker: var(--wl-border-color-darker);
  --el-fill-color: var(--wl-fill-color);
  --el-fill-color-light: var(--wl-fill-color-light);
  --el-fill-color-lighter: var(--wl-fill-color-lighter);
  --el-fill-color-dark: var(--wl-fill-color-dark);
  --el-fill-color-darker: var(--wl-fill-color-darker);
  --el-fill-color-blank: var(--wl-fill-color-blank);
  --el-mask-color: var(--wl-mask-color);
  --el-mask-color-extra-light: var(--wl-mask-color-extra-light);
  --el-font-size-extra-large: var(--wl-font-size-extra-large);
  --el-font-size-large: var(--wl-font-size-large);
  --el-font-size-medium: var(--wl-font-size-medium);
  --el-font-size-base: var(--wl-font-size-body);
  --el-font-size-small: var(--wl-font-size-small);
  --el-font-size-extra-small: var(--wl-font-size-extra-small);
  --el-font-weight-primary: var(--wl-font-weight-primary);
  --el-font-weight-light: var(--wl-font-weight-light);
  --el-font-weight-regular: var(--wl-font-weight-regular);
  --el-font-weight-medium: var(--wl-font-weight-medium);
  --el-font-weight-semi: var(--wl-font-weight-semi);
  --el-box-shadow: var(--wl-shadow);
  --el-box-shadow-light: var(--wl-shadow-light);
  --el-box-shadow-lighter: var(--wl-shadow-lighter);
  --el-box-shadow-dark: var(--wl-shadow-dark);
  --el-border-radius-base: var(--wl-radius-control);
  --el-border-radius-small: var(--wl-border-radius-small);
  --el-border-radius-round: var(--wl-border-radius-round);
  --el-border-radius-circle: var(--wl-border-radius-circle);
  --el-line-height-1: var(--wl-line-height-1);
  --el-line-height-2: var(--wl-line-height-2);
  --el-line-height-3: var(--wl-line-height-3);
  --el-line-height-4: var(--wl-line-height-4);
  --el-line-height-5: var(--wl-line-height-5);
  --el-line-height-6: var(--wl-line-height-6);
  --el-line-height-7: var(--wl-line-height-7);
  --el-line-height-8: var(--wl-line-height-8);
  --el-line-height-9: var(--wl-line-height-9);
  --el-component-size-small: var(--wl-component-size-small);
  --el-component-size-large: var(--wl-component-size-large);
  --el-component-size-default: var(--wl-component-size-default);
  --el-padding: var(--wl-padding);
  --el-padding-large: var(--wl-padding-large);
  --el-padding-small: var(--wl-padding-small);
  --el-sidebar-bg: var(--wl-sidebar-bg);
  --el-sidebar-bg-active: var(--wl-sidebar-bg-active);
  --el-sidebar-width: var(--wl-sidebar-width);
  --el-menu-item-font-size: var(--wl-menu-item-font-size);
  --el-menu-item-height: var(--wl-menu-item-height);
  --el-color-primary: var(--wl-color-primary);
  --el-color-primary-light-1: var(--wl-color-primary-light-1);
  --el-color-primary-light-2: var(--wl-color-primary-light-2);
  --el-color-primary-light-3: var(--wl-color-primary-light-3);
  --el-color-primary-light-4: var(--wl-color-primary-light-4);
  --el-color-primary-light-5: var(--wl-color-primary-light-5);
  --el-color-primary-light-6: var(--wl-color-primary-light-6);
  --el-color-primary-light-7: var(--wl-color-primary-light-7);
  --el-color-primary-light-8: var(--wl-color-primary-light-8);
  --el-color-primary-light-9: var(--wl-color-primary-light-9);
  --el-color-primary-dark-1: var(--wl-color-primary-dark-1);
  --el-color-primary-dark-2: var(--wl-color-primary-dark-2);
  --el-color-primary-dark-3: var(--wl-color-primary-dark-3);
  --el-color-primary-dark-4: var(--wl-color-primary-dark-4);
  --el-color-success: var(--wl-color-success);
  --el-color-success-light-1: var(--wl-color-success-light-1);
  --el-color-success-light-2: var(--wl-color-success-light-2);
  --el-color-success-light-3: var(--wl-color-success-light-3);
  --el-color-success-light-4: var(--wl-color-success-light-4);
  --el-color-success-light-5: var(--wl-color-success-light-5);
  --el-color-success-light-6: var(--wl-color-success-light-6);
  --el-color-success-light-7: var(--wl-color-success-light-7);
  --el-color-success-light-8: var(--wl-color-success-light-8);
  --el-color-success-light-9: var(--wl-color-success-light-9);
  --el-color-success-dark-1: var(--wl-color-success-dark-1);
  --el-color-success-dark-2: var(--wl-color-success-dark-2);
  --el-color-success-dark-3: var(--wl-color-success-dark-3);
  --el-color-success-dark-4: var(--wl-color-success-dark-4);
  --el-color-warning: var(--wl-color-warning);
  --el-color-warning-light-1: var(--wl-color-warning-light-1);
  --el-color-warning-light-2: var(--wl-color-warning-light-2);
  --el-color-warning-light-3: var(--wl-color-warning-light-3);
  --el-color-warning-light-4: var(--wl-color-warning-light-4);
  --el-color-warning-light-5: var(--wl-color-warning-light-5);
  --el-color-warning-light-6: var(--wl-color-warning-light-6);
  --el-color-warning-light-7: var(--wl-color-warning-light-7);
  --el-color-warning-light-8: var(--wl-color-warning-light-8);
  --el-color-warning-light-9: var(--wl-color-warning-light-9);
  --el-color-warning-dark-1: var(--wl-color-warning-dark-1);
  --el-color-warning-dark-2: var(--wl-color-warning-dark-2);
  --el-color-warning-dark-3: var(--wl-color-warning-dark-3);
  --el-color-warning-dark-4: var(--wl-color-warning-dark-4);
  --el-color-primary-rgb: var(--wl-color-primary-rgb);
}
:root[data-wl-theme-host][data-wl-theme="base"], :root[data-wl-theme-host][data-wl-theme="base"] body, [data-wl-theme-scope="base"] {
  --wl-theme-id: base;
  --wl-color-danger: #c23849;
  --wl-color-error: #c23849;
  --wl-color-danger-light-1: #c84c5b;
  --wl-color-error-light-1: #c84c5b;
  --wl-color-danger-light-2: #ce606d;
  --wl-color-error-light-2: #ce606d;
  --wl-color-danger-light-3: #d47480;
  --wl-color-error-light-3: #d47480;
  --wl-color-danger-light-4: #da8892;
  --wl-color-error-light-4: #da8892;
  --wl-color-danger-light-5: #e19ca4;
  --wl-color-error-light-5: #e19ca4;
  --wl-color-danger-light-6: #e7afb6;
  --wl-color-error-light-6: #e7afb6;
  --wl-color-danger-light-7: #edc3c8;
  --wl-color-error-light-7: #edc3c8;
  --wl-color-danger-light-8: #f3d7db;
  --wl-color-error-light-8: #f3d7db;
  --wl-color-danger-light-9: #f9ebed;
  --wl-color-error-light-9: #f9ebed;
  --wl-color-danger-dark-1: #af3242;
  --wl-color-error-dark-1: #af3242;
  --wl-color-danger-dark-2: #9b2d3a;
  --wl-color-error-dark-2: #9b2d3a;
  --wl-color-danger-dark-3: #882733;
  --wl-color-error-dark-3: #882733;
  --wl-color-danger-dark-4: #74222c;
  --wl-color-error-dark-4: #74222c;
  --wl-text-primary: #192840;
  --wl-text-regular: #485871;
  --wl-text-secondary: #697b95;
  --wl-border-color: #d9e0eb;
  --wl-fill-color-light: #f3f6fb;
  --wl-radius-control: 8px;
  --wl-sidebar-bg: #192740;
  --wl-surface-page: #f5f7fb;
  --wl-form-height: 32px;
  --wl-form-font-size: 14px;
  --wl-form-gap: 12px;
  --wl-form-label-gap: 12px;
  --wl-tree-height: 36px;
  --wl-tree-radius: 8px;
  --wl-pagination-height: 28px;
  --wl-pagination-font-size: 14px;
  --wl-panel-radius: 12px;
  --wl-table-row-height: 40px;
  --wl-jh-pagination-height: 28px;
  --wl-color-primary: #3157d5;
  --wl-color-primary-light-1: #4668d9;
  --wl-color-primary-light-2: #5a79dd;
  --wl-color-primary-light-3: #6f89e2;
  --wl-color-primary-light-4: #839ae6;
  --wl-color-primary-light-5: #98abea;
  --wl-color-primary-light-6: #adbcee;
  --wl-color-primary-light-7: #c1cdf2;
  --wl-color-primary-light-8: #d6ddf7;
  --wl-color-primary-light-9: #eaeefb;
  --wl-color-primary-dark-1: #2c4ec0;
  --wl-color-primary-dark-2: #2746aa;
  --wl-color-primary-dark-3: #223d95;
  --wl-color-primary-dark-4: #1d3480;
  --wl-color-success: #168461;
  --wl-color-success-light-1: #2d9071;
  --wl-color-success-light-2: #459d81;
  --wl-color-success-light-3: #5ca990;
  --wl-color-success-light-4: #73b5a0;
  --wl-color-success-light-5: #8bc2b0;
  --wl-color-success-light-6: #a2cec0;
  --wl-color-success-light-7: #b9dad0;
  --wl-color-success-light-8: #d0e6df;
  --wl-color-success-light-9: #e8f3ef;
  --wl-color-success-dark-1: #147757;
  --wl-color-success-dark-2: #126a4e;
  --wl-color-success-dark-3: #0f5c44;
  --wl-color-success-dark-4: #0d4f3a;
  --wl-color-warning: #be7314;
  --wl-color-warning-light-1: #c5812c;
  --wl-color-warning-light-2: #cb8f43;
  --wl-color-warning-light-3: #d29d5b;
  --wl-color-warning-light-4: #d8ab72;
  --wl-color-warning-light-5: #dfb98a;
  --wl-color-warning-light-6: #e5c7a1;
  --wl-color-warning-light-7: #ecd5b9;
  --wl-color-warning-light-8: #f2e3d0;
  --wl-color-warning-light-9: #f9f1e8;
  --wl-color-warning-dark-1: #ab6812;
  --wl-color-warning-dark-2: #985c10;
  --wl-color-warning-dark-3: #85510e;
  --wl-color-warning-dark-4: #72450c;
  --wl-color-primary-rgb: 49, 87, 213;
}
:root[data-wl-theme-host][data-wl-theme="walsin"], :root[data-wl-theme-host][data-wl-theme="walsin"] body, [data-wl-theme-scope="walsin"] {
  --wl-theme-id: walsin;
  --wl-color-danger: #bb2d3f;
  --wl-color-error: #bb2d3f;
  --wl-color-danger-light-1: #c34253;
  --wl-color-error-light-1: #c34253;
  --wl-color-danger-light-2: #ca5766;
  --wl-color-error-light-2: #ca5766;
  --wl-color-danger-light-3: #d16b78;
  --wl-color-error-light-3: #d16b78;
  --wl-color-danger-light-4: #d8808b;
  --wl-color-error-light-4: #d8808b;
  --wl-color-danger-light-5: #dd969f;
  --wl-color-error-light-5: #dd969f;
  --wl-color-danger-light-6: #e4abb2;
  --wl-color-error-light-6: #e4abb2;
  --wl-color-danger-light-7: #e8c0c5;
  --wl-color-error-light-7: #e8c0c5;
  --wl-color-danger-light-8: #f0d5d9;
  --wl-color-error-light-8: #f0d5d9;
  --wl-color-danger-light-9: #f7eaec;
  --wl-color-error-light-9: #f7eaec;
  --wl-color-danger-dark-1: #962433;
  --wl-color-error-dark-1: #962433;
  --wl-color-danger-dark-2: #711b26;
  --wl-color-error-dark-2: #711b26;
  --wl-color-danger-dark-3: #4b1219;
  --wl-color-error-dark-3: #4b1219;
  --wl-color-danger-dark-4: #26090d;
  --wl-color-error-dark-4: #26090d;
  --wl-text-primary: rgba(0, 0, 0, 0.85);
  --wl-text-regular: rgba(0, 0, 0, 0.65);
  --wl-text-secondary: rgba(0, 0, 0, 0.45);
  --wl-border-color: #d9d9d9;
  --wl-fill-color-light: rgba(0, 0, 0, 0.02);
  --wl-radius-control: 6px;
  --wl-sidebar-bg: #10182C;
  --wl-surface-page: #f5f5f5;
  --wl-form-height: 26px;
  --wl-form-font-size: 12px;
  --wl-form-gap: 8px;
  --wl-form-label-gap: 16px;
  --wl-tree-height: 32px;
  --wl-tree-radius: 6px;
  --wl-pagination-height: 24px;
  --wl-pagination-font-size: 12px;
  --wl-panel-radius: 8px;
  --wl-table-row-height: 36px;
  --wl-jh-pagination-height: 26px;
  --wl-color-primary: #002a8f;
  --wl-color-primary-light-1: #1a3f9a;
  --wl-color-primary-light-2: #3355a5;
  --wl-color-primary-light-3: #4d6ab1;
  --wl-color-primary-light-4: #667fbc;
  --wl-color-primary-light-5: #8094c7;
  --wl-color-primary-light-6: #99aad2;
  --wl-color-primary-light-7: #b2bfdd;
  --wl-color-primary-light-8: #ccd4e9;
  --wl-color-primary-light-9: #e5eaf4;
  --wl-color-primary-dark-1: #002681;
  --wl-color-primary-dark-2: #002272;
  --wl-color-primary-dark-3: #001d64;
  --wl-color-primary-dark-4: #001956;
  --wl-color-success: #2bb268;
  --wl-color-success-light-1: #40ba77;
  --wl-color-success-light-2: #55c286;
  --wl-color-success-light-3: #6bcb95;
  --wl-color-success-light-4: #80d3a4;
  --wl-color-success-light-5: #95dbb4;
  --wl-color-success-light-6: #aae3c3;
  --wl-color-success-light-7: #bfebd2;
  --wl-color-success-light-8: #d5f4e1;
  --wl-color-success-light-9: #eaf9f0;
  --wl-color-success-dark-1: #229051;
  --wl-color-success-dark-2: #1b733f;
  --wl-color-success-dark-3: #14562f;
  --wl-color-success-dark-4: #0d3a20;
  --wl-color-warning: #ea9a13;
  --wl-color-warning-light-1: #eca42b;
  --wl-color-warning-light-2: #efae42;
  --wl-color-warning-light-3: #f1b85a;
  --wl-color-warning-light-4: #f3c171;
  --wl-color-warning-light-5: #f5cb89;
  --wl-color-warning-light-6: #f7d5a1;
  --wl-color-warning-light-7: #f9dfb8;
  --wl-color-warning-light-8: #fce8d0;
  --wl-color-warning-light-9: #fef2e7;
  --wl-color-warning-dark-1: #c47f0e;
  --wl-color-warning-dark-2: #9d650a;
  --wl-color-warning-dark-3: #754a07;
  --wl-color-warning-dark-4: #4e3004;
  --wl-color-primary-rgb: 0, 42, 143;
}
/* Element Plus 的局部变量作用域。兼容层的 DOM 补偿与品牌强制锁不进入此入口。 */
:is(:root[data-wl-theme-host] body, [data-wl-theme-scope]) .el-tree {
  --el-tree-node-content-height: var(--wl-tree-height);
  --el-tree-node-hover-bg-color: var(--wl-color-primary-light-9);
}
:is(:root[data-wl-theme-host] body, [data-wl-theme-scope]) .el-tree .el-tree-node__content {
  min-height: var(--wl-tree-height);
  border-radius: var(--wl-tree-radius);
}
:is(:root[data-wl-theme-host] body, [data-wl-theme-scope]) .el-pagination {
  --el-pagination-button-width: var(--wl-pagination-height);
  --el-pagination-button-height: var(--wl-pagination-height);
  --el-pagination-button-font-size: var(--wl-pagination-font-size);
}
:is(:root[data-wl-theme-host] body, [data-wl-theme-scope]) .el-form {
  --el-component-size: var(--wl-form-height);
  --el-font-size-base: var(--wl-form-font-size);
}
:is(:root[data-wl-theme-host] body, [data-wl-theme-scope]) .el-form .el-form-item {
  margin-bottom: var(--wl-form-gap);
  --el-form-label-font-size: var(--wl-form-font-size);
}
:is(:root[data-wl-theme-host] body, [data-wl-theme-scope]) .el-form .el-form-item.is-error {
  margin-bottom: max(var(--wl-form-gap), 18px);
}
:is(:root[data-wl-theme-host] body, [data-wl-theme-scope]) .el-form .el-form-item__label {
  padding-inline-end: var(--wl-form-label-gap);
}
:is(:root[data-wl-theme-host] body, [data-wl-theme-scope]) .el-form :is(.el-input, .el-select, .el-date-editor) {
  --el-input-height: var(--wl-form-height);
  --el-input-font-size: var(--wl-form-font-size);
}
:is(:root[data-wl-theme-host] body, [data-wl-theme-scope]) .el-form .el-select__wrapper {
  min-height: var(--wl-form-height);
  font-size: var(--wl-form-font-size);
}
:is(:root[data-wl-theme-host] body, [data-wl-theme-scope]) .el-dialog {
  --el-dialog-border-radius: var(--wl-panel-radius);
}
:is(:root[data-wl-theme-host] body, [data-wl-theme-scope]) .el-card {
  --el-card-border-radius: var(--wl-panel-radius);
}
:is(:root[data-wl-theme-host] body, [data-wl-theme-scope]) .el-table {
  --el-table-header-bg-color: var(--wl-fill-color-lighter);
  --el-table-header-text-color: var(--wl-text-primary);
  --el-table-text-color: var(--wl-text-regular);
  --el-table-row-hover-bg-color: var(--wl-color-primary-light-9);
}
/* defineColumns 的居中桥接。仅适用于已标记的表格列，不改变其他组件内的布局。 */
:is(:root[data-wl-theme-host] body, [data-wl-theme-scope]) :is(.ag-header-cell, .ag-header-group-cell).wl-ui-table-header-align--center
  :is(.ag-header-cell-label, .ag-header-group-cell-label),
:is(:root[data-wl-theme-host] body, [data-wl-theme-scope]) .ag-cell.wl-ui-table-cell-align--center,
:is(:root[data-wl-theme-host] body, [data-wl-theme-scope]) .ag-cell.wl-ui-table-cell-align--center :is(.ag-cell-wrapper, .ag-cell-value) {
  text-align: center;
  justify-content: center;
}
/* R001。仅约束表头和数据格。展开区、表单、树缩进与既有显式方向仍由各自组件处理。 */
:is(:root[data-wl-theme-host] body, [data-wl-theme-scope]) .el-table :is(th, td).el-table__cell:not(.is-left, .is-right, .el-table__expanded-cell),
:is(:root[data-wl-theme-host] body, [data-wl-theme-scope]) .el-table :is(th, td).el-table__cell:not(.is-left, .is-right, .el-table__expanded-cell) > .cell {
  text-align: center;
  justify-content: center;
}
/* Tooltip 内联宽度比列窄，左右均分剩余空间，保留组件的溢出测量。 */
:is(:root[data-wl-theme-host] body, [data-wl-theme-scope]) .el-table td.el-table__cell:not(.is-left, .is-right, .el-table__expanded-cell) > .cell.el-tooltip {
  margin-inline: auto;
}
/* Element Plus 省略 size 时没有 --default 类。排除明确指定的密度，包括嵌套小表。 */
:is(:root[data-wl-theme-host] body, [data-wl-theme-scope]) :is(.el-table, .el-table--default) :is(.el-table__header-wrapper, .el-table__fixed-header-wrapper) th:not(:where(.el-table--small *, .el-table--large *)) {
  height: var(--wl-table-header-height, 36px);
  font-size: var(--wl-font-size-body, 14px);
}
:is(:root[data-wl-theme-host] body, [data-wl-theme-scope]) .el-table .el-table__row:not(:where(.el-table--small *, .el-table--large *)) {
  height: var(--wl-table-row-height, 36px);
}
/* 让行高决定上下留白，保留多行内容、展开区和业务显式尺寸。 */
:is(:root[data-wl-theme-host] body, [data-wl-theme-scope]) .el-table :is(.el-table__row, .el-table__header tr) > .el-table__cell:not(.el-table__expanded-cell, :where(.el-table--small *, .el-table--large *)) {
  padding-block: 0;
}
`;
