import Disclosure from "./Disclosure.jsx";
import Input from "./Input.jsx";

const meta = {
  title: "Durin DS/Forms/Disclosure",
  component: Disclosure,
};

export default meta;

export const OptionalSettings = {
  args: { title: "Advanced settings", summary: "Use defaults", icon: "tune" },
  render: (props) => <Disclosure {...props}><Input label="Timeout in seconds" type="number" min="1" /></Disclosure>,
};
