class DecalError(Exception):
    """A problem the user can act on; shown without a traceback."""


class Stopped(DecalError):
    """The user or an AI pressed stop. `checkpoint` is the last file the fitter saved, if any."""

    def __init__(self, message="Stopped.", checkpoint=None):
        super().__init__(message)
        self.checkpoint = checkpoint
