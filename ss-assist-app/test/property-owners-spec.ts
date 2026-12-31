import { specSections, type SpecSection } from "../src/domain/build/spec-sections";
import specification from "./fixtures/specs/property-owners.txt?raw";

// The made-up property owners specification of E4, for the tests of src/. eval/e4/specification.txt is a link to the same file, because the
// copy to the Workers repo has no eval/.

export { specification };
export const propertyOwners = (): { sections: SpecSection[] } => ({ sections: specSections(specification) });
