// Vesper Shell — Gaussian blur + evening palette for GNOME Shell 46+
import Shell from 'gi://Shell';
import St from 'gi://St';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';

export default class VesperShell extends Extension {
    enable() {
        this._settings = this.getSettings();
        this._effects = [];
        this._signals = [];
        this._apply();
        this._signals.push(this._settings.connect('changed', () => {
            this._remove();
            this._apply();
        }));
        Main.panel.add_style_class_name('vesper-panel');
        Main.overview._overview?.add_style_class_name?.('vesper-overview');
    }

    _blur(actor, name) {
        if (!actor)
            return;
        const fx = new Shell.BlurEffect({
            radius: this._settings.get_int('blur-radius'),
            brightness: this._settings.get_double('blur-brightness'),
            mode: Shell.BlurMode.BACKGROUND,
        });
        actor.add_effect_with_name(name, fx);
        this._effects.push([actor, name]);
    }

    _apply() {
        if (this._settings.get_boolean('blur-panel'))
            this._blur(Main.panel, 'vesper-blur-panel');
        if (this._settings.get_boolean('blur-dash'))
            this._blur(Main.overview.dash?._background, 'vesper-blur-dash');
        if (this._settings.get_boolean('blur-overview')) {
            // Background blur on the overview's workspace backdrop
            const bg = Main.layoutManager._backgroundGroup;
            if (bg) {
                this._ovShow = Main.overview.connect('showing', () => this._blur(bg, 'vesper-blur-overview'));
                this._ovHide = Main.overview.connect('hidden', () => {
                    bg.remove_effect_by_name('vesper-blur-overview');
                    this._effects = this._effects.filter(([, n]) => n !== 'vesper-blur-overview');
                });
            }
        }
    }

    _remove() {
        for (const [actor, name] of this._effects)
            actor.remove_effect_by_name?.(name);
        this._effects = [];
        if (this._ovShow) { Main.overview.disconnect(this._ovShow); this._ovShow = null; }
        if (this._ovHide) { Main.overview.disconnect(this._ovHide); this._ovHide = null; }
    }

    disable() {
        this._remove();
        for (const id of this._signals)
            this._settings.disconnect(id);
        this._signals = [];
        Main.panel.remove_style_class_name('vesper-panel');
        this._settings = null;
    }
}
