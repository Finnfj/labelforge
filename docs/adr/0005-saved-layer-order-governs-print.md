# Saved layer order governs print

The editor uses the document's layer order, but print currently puts crisp content above photos regardless of that order. Use the saved order for both editor and print, while retaining the different rendering rules for crisp content and photos. White in an upper layer leaves bare stock, fully transparent areas reveal lower layers, and partial transparency blends against the actual content beneath it.

Keeping crisp content above photos would preserve some existing printouts but keep the editor misleading whenever a photo is brought forward. Apply the new rule to all labels without migrating them or adding a legacy mode: existing labels with overlapping elements may print differently.
