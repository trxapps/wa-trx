export type FlowJsonVersion = "7.3" | "7.0" | "6.0";

export type FlowCategory =
  | "OTHER"
  | "CUSTOMER_SUPPORT"
  | "APPOINTMENT_BOOKING"
  | "SIGN_UP"
  | "LEAD_GENERATION"
  | "SURVEY"
  | "CONTACT_US";

export type FlowImageFormat = "raw_base64" | "data_uri";

export type FlowComponentType =
  | "Image"
  | "TextHeading"
  | "TextSubheading"
  | "TextBody"
  | "TextCaption"
  | "TextInput"
  | "TextArea"
  | "RadioButtonsGroup"
  | "CheckboxGroup"
  | "Dropdown"
  | "DatePicker"
  | "OptIn"
  | "Footer";

export interface FlowOption {
  id: string;
  title: string;
  description?: string;
}

export interface FlowComponentDraft {
  id: string;
  type: FlowComponentType;
  text?: string;
  name?: string;
  label?: string;
  helperText?: string;
  inputType?: "text" | "email" | "number" | "phone" | "password";
  required?: boolean;
  options?: FlowOption[];
  footerAction?: "complete" | "navigate";
  nextScreenId?: string;
  // Image component properties (Meta WhatsApp Flows)
  src?: string;
  scaleType?: "contain" | "cover";
  aspectRatio?: number;
  altText?: string;
  width?: number;
  height?: number;
  stripDataPrefix?: boolean;
}

export interface FlowScreenDraft {
  id: string;
  title: string;
  terminal: boolean;
  success: boolean;
  components: FlowComponentDraft[];
}

export interface MetaFlowSummary {
  id: string;
  name: string;
  status: string;
  categories?: string[];
  validation_errors?: Array<{ message?: string; error?: string }>;
}
