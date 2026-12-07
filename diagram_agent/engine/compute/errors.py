"""Errors the built-in agent raises. Their messages are shown to the user."""
from __future__ import annotations


class EngineError(RuntimeError):
    """The agent could not do what was asked (server down, busy port, bad reply)."""


class ConfigError(EngineError):
    """A setting, the model folder or the llama-server program is wrong or missing."""


class ModelUnavailable(EngineError):
    """The requested model is not among the ones the server offers."""
