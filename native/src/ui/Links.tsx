import { openPage } from "@/lib/browser";
import { T } from "./kit";
import { Text, type TextProps } from "react-native";

const URL_RE = /(https?:\/\/[^\s<>()]+[^\s<>().,;:!?])/g;

/** Plain text whose web addresses can be tapped. */
export const Links = ({ children, ...p }: Omit<TextProps, "children"> & { children: string }) => (
  <T kind="small" selectable {...p}>
    {children.split(URL_RE).map((part, i) =>
      i % 2 ? (
        <Text
          key={i}
          accessibilityRole="link"
          style={{ textDecorationLine: "underline" }}
          onPress={() => void openPage(part)}
        >
          {part}
        </Text>
      ) : (
        part
      ),
    )}
  </T>
);
